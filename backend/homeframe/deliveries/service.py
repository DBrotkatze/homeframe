"""Packages (#348): one reader of the house's package sensors for every screen.

Found on their own (sources.py) from Home Assistant's registry, again on each
connect and registry change and every few minutes; their states held while
the feature is on, and nothing at all held or said while it is off.

What every screen is told (`view`), pushed to the walls (a `packages`
directive) and the TVs (their config) when it changes:

    {on, today, delivered, delivered_count, on_the_way, porch, sources}

- `today`: packages coming today, delivered or not (None: no source knows today's);
- `delivered`: the names of what was delivered today ("UPS", "Amazon"), and
  `delivered_count` how many;
- `on_the_way`: 17TRACK's packages in transit, no day known;
- `porch`: a package at the door, `{since, place, camera, snapshot}`, or None.

17TRACK keeps a count per status, not per day: a delivered count that grows
is a delivery now, remembered until midnight. The first read after a start
is the baseline: nothing already delivered is said again.

**Alerts** (Household → Packages, each off until switched on): a delivery,
on the screens for half an hour; a package at the door, with its camera,
until it is gone; and a reminder while it is still there: at dusk (the sun
down, from Home Assistant's `sun.sun`), when it rains (the house's weather),
or after a while (two hours unless set). Each reminder is said once a visit.
The alerts are this server's own (alerts/house.py `raise_alert`), in the
house's language (words.py).
"""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Any

from homeframe.core.logging import get_logger
from homeframe.deliveries import sources as src
from homeframe.deliveries import words

log = get_logger(__name__)

FEATURE = "packages"
COLLECTION = "packages"
RECORD = "settings"
DELIVERED_KEY = "packages-delivered"
PORCH_KEY = "packages-porch"
KIND = "package"
#: How long a delivery stays on the screens.
DELIVERED_SECONDS = 1800
#: How often the sources are found again and the reminders looked at.
TICK_SECONDS = 60.0
REDISCOVER_SECONDS = 300.0
#: The reminder "after a while", unless set (minutes); 0 is never.
REMIND_AFTER_MINUTES = 120
#: A package must have been there this long for dusk or rain to remind of it
#: (one that came after dark has had its own alert).
SETTLED_SECONDS = 900.0
#: Without `sun.sun`, dusk is this hour of the house's clock.
DUSK_HOUR = 18
SUN = "sun.sun"
RAIN = frozenset({"rainy", "pouring", "lightning-rainy", "snowy-rainy", "hail"})
MAX_PICKED = 20


def default_settings() -> dict[str, Any]:
    return {"picked": [], "ignored": [], "alert_delivered": False, "alert_porch": False,
            "remind": False, "remind_after_minutes": REMIND_AFTER_MINUTES}


def clean_settings(raw: dict[str, Any] | None) -> dict[str, Any]:
    out = default_settings()
    raw = raw or {}
    picked = []
    for item in raw.get("picked") or []:
        if not isinstance(item, dict):
            continue
        entity_id = str(item.get("entity_id") or "").strip()
        role = str(item.get("role") or "")
        if role in src.PICKABLE and "." in entity_id and len(entity_id) <= 255:
            picked.append({"entity_id": entity_id, "role": role,
                           "name": str(item.get("name") or "").strip()[:40]})
    out["picked"] = picked[:MAX_PICKED]
    out["ignored"] = sorted({str(i) for i in raw.get("ignored") or [] if "." in str(i)})[:100]
    for key in ("alert_delivered", "alert_porch", "remind"):
        out[key] = bool(raw.get(key, False))
    try:
        minutes = int(raw.get("remind_after_minutes", REMIND_AFTER_MINUTES))
    except (TypeError, ValueError):
        minutes = REMIND_AFTER_MINUTES
    out["remind_after_minutes"] = max(0, min(minutes, 24 * 60))
    return out


def snapshot_path(camera: str) -> str | None:
    """Where a screen reads the door camera's picture: Frigate's by its name,
    Home Assistant's by its `camera.x` (api/frigate.py, api/ha_camera.py)."""
    if not camera:
        return None
    if camera.startswith("camera."):
        return f"/api/ha-camera/snapshot/{camera}"
    return f"/api/frigate/snapshot/{camera}"


class DeliveriesService:
    def __init__(
        self,
        ctx: Any,
        *,
        clock: Callable[[], float] = time.time,
        now: Callable[[], datetime] | None = None,
    ) -> None:
        self._ctx = ctx
        self._clock = clock
        self._now = now or datetime.now
        self.sources: list[src.Source] = []
        self._held: set[str] = set()
        self._unlisten: Callable[[], None] | None = None
        self._loop: asyncio.Task | None = None
        self._pending: asyncio.Task | None = None
        self._tasks: set[asyncio.Task] = set()
        self._found_at = 0.0
        self._weather = ""
        # The day's memory: 17TRACK's deliveries and the counts they grew from.
        self._day = ""
        self._tracked: dict[str, int] | None = None
        self._tracked_names: dict[str, list[str]] = {}
        self._tracked_today: list[str] = []
        # What each Mail and Packages carrier had delivered at the last read.
        self._delivered_seen: dict[str, int] | None = None
        # A package at the door: which sensors were on, and the reminders said.
        self._porch_seen: set[str] | None = None
        self._reminded: set[str] = set()
        self._view: dict[str, Any] = {"on": False}
        #: Called with nothing when the TVs' line changed (tv/server.py binds it).
        self.push_tvs: Callable[[], Awaitable[Any]] | None = None
        #: What the alerts raised, for the tests: (key, title, message).
        self.raised: list[tuple[str, str, str]] = []

    # --- settings ---------------------------------------------------------------

    def _col(self):
        return self._ctx.store.collection(COLLECTION, revisions=False)

    def settings(self) -> dict[str, Any]:
        try:
            return clean_settings(self._col().get(RECORD))
        except Exception:  # noqa: BLE001 - never set up is the defaults
            return default_settings()

    async def save_settings(self, patch: dict[str, Any]) -> dict[str, Any]:
        saved = clean_settings({**self.settings(), **patch})
        self._col().put(RECORD, saved)
        self._found_at = 0.0
        await self.refresh()
        return saved

    def on(self) -> bool:
        from homeframe.features.gates import feature_on

        try:
            return feature_on(self._ctx, FEATURE)
        except Exception:  # noqa: BLE001 - no switches yet: off
            return False

    # --- lifecycle ----------------------------------------------------------------

    async def start(self) -> None:
        states = getattr(self._ctx, "states", None)
        if states is not None:
            self._unlisten = states.listen(self._on_change)
        ha = getattr(self._ctx, "ha", None)
        if ha is not None and hasattr(ha, "on_connect"):
            ha.on_connect(self.refresh)
        registry = getattr(self._ctx, "registry", None)
        if registry is not None and hasattr(registry, "on_change"):
            registry.on_change(self._registry_changed)
        await self.refresh()
        self._loop = asyncio.get_running_loop().create_task(self._run())

    async def stop(self) -> None:
        if self._unlisten is not None:
            self._unlisten()
            self._unlisten = None
        for task in [self._loop, self._pending, *self._tasks]:
            if task is not None:
                task.cancel()
        states = getattr(self._ctx, "states", None)
        if states is not None and self._held:
            with contextlib.suppress(Exception):
                await states.release(self._held)
        self._held = set()

    async def _run(self) -> None:
        while True:
            await asyncio.sleep(TICK_SECONDS)
            try:
                if self._clock() - self._found_at >= REDISCOVER_SECONDS:
                    await self.refresh()
                else:
                    await self.evaluate()
            except Exception:  # noqa: BLE001 - the loop goes on; the next look tries again
                log.exception("packages_tick_failed")

    def _registry_changed(self) -> None:
        self._found_at = 0.0
        self._spawn(self.refresh())

    def _spawn(self, coro: Any) -> None:
        try:
            task = asyncio.get_running_loop().create_task(coro)
        except RuntimeError:
            coro.close()
            return
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    # --- finding the sensors --------------------------------------------------------

    def _frigate_names(self) -> list[str]:
        frigate = getattr(self._ctx, "frigate", None)
        try:
            cached = frigate.cached_cameras() if frigate is not None else None
        except Exception:  # noqa: BLE001 - no Frigate is no names
            cached = None
        return [c.name for c in cached or [] if getattr(c, "enabled", True)]

    def _entities(self) -> list[Any]:
        snapshot = getattr(getattr(self._ctx, "registry", None), "snapshot", None)
        return list((getattr(snapshot, "entities", None) or {}).values())

    def found(self) -> list[src.Source]:
        """The sources as the settings and Home Assistant's registry say now."""
        settings = self.settings()
        return src.discover(self._entities(), picked=settings["picked"],
                            ignored=settings["ignored"], frigate=self._frigate_names())

    def _house_weather(self, entities: list[Any]) -> str:
        ids = sorted(e.entity_id for e in entities if e.domain == "weather")
        if "weather.forecast_home" in ids:
            return "weather.forecast_home"
        return ids[0] if ids else ""

    async def refresh(self) -> None:
        """Find the sources again and hold their states (or let go of them all, off)."""
        on = self.on()
        try:
            self.sources = self.found() if on else []
        except Exception:  # noqa: BLE001 - keep what was found
            log.exception("packages_discover_failed")
        self._found_at = self._clock()
        wanted = {s.entity_id for s in self.sources}
        if on and wanted:
            self._weather = self._house_weather(self._entities())
            wanted |= {SUN} | ({self._weather} if self._weather else set())
        states = getattr(self._ctx, "states", None)
        if states is not None:
            try:
                if wanted - self._held:
                    await states.acquire(wanted - self._held)
                if self._held - wanted:
                    await states.release(self._held - wanted)
                self._held = wanted
            except Exception as exc:  # noqa: BLE001 - no Home Assistant yet: again on the next look
                log.debug("packages_acquire_failed", error=str(exc))
        await self.evaluate()

    # --- reading ------------------------------------------------------------------

    def _on_change(self, changes: dict[str, Any]) -> None:
        """From Home Assistant's read loop: must not block."""
        if not any(entity_id in self._held for entity_id in changes):
            return
        if self._pending is not None and not self._pending.done():
            return
        try:
            self._pending = asyncio.get_running_loop().create_task(self._soon())
        except RuntimeError:
            self._pending = None

    async def _soon(self) -> None:
        await asyncio.sleep(0.5)
        try:
            await self.evaluate()
        except Exception:  # noqa: BLE001 - a fire-and-forget task's raise is otherwise lost
            log.exception("packages_evaluate_failed")

    def _states(self) -> dict[str, Any]:
        states = getattr(self._ctx, "states", None)
        if states is None:
            return {}
        return {entity_id: states.get(entity_id) for entity_id in self._held}

    def _new_day(self) -> None:
        day = self._now().date().isoformat()
        if day != self._day:
            self._day = day
            self._tracked_today = []
            self._reminded = set()

    async def evaluate(self) -> dict[str, Any]:
        """Read the sensors, say what is new, and tell the screens when it changed."""
        if not self.on():
            return self._publish({"on": False}, clear=True)
        if not self.sources:
            # On, with nothing in Home Assistant to read: the screens say nothing,
            # and the admin says what to add.
            return self._publish({"on": True, "today": None, "delivered": [],
                                  "delivered_count": 0, "on_the_way": None, "porch": None,
                                  "sources": 0}, clear=True)
        self._new_day()
        states = self._states()
        reading = src.read(self.sources, states)
        settings = self.settings()
        fresh = self._tracked_deliveries(reading, states) + self._carrier_deliveries(reading)
        delivered = [*reading.delivered, *self._tracked_today]
        counted = reading.delivered_total if reading.delivered_total is not None else (
            sum(reading.delivered.values()))
        delivered_count = counted + len(self._tracked_today)
        today = reading.coming
        if today is not None:
            today += counted
        porch = self._porch(reading)
        view = {
            "on": True,
            "today": today,
            "delivered": delivered,
            "delivered_count": delivered_count,
            "on_the_way": reading.on_the_way,
            "porch": porch,
            "sources": len(self.sources),
        }
        if fresh and settings["alert_delivered"]:
            self._alert_delivered(fresh)
        self._porch_alerts(reading, porch, settings, states)
        return self._publish(view)

    def _tracked_deliveries(self, reading: src.Reading, states: dict[str, Any]) -> list[str]:
        """17TRACK's delivered counts that grew since the last read: delivered now."""
        names_now = {e: src.package_names(states.get(e)) for e in reading.tracked}
        if self._tracked is None:
            self._tracked, self._tracked_names = dict(reading.tracked), names_now
            return []
        fresh: list[str] = []
        for entity_id, count in reading.tracked.items():
            before = self._tracked.get(entity_id)
            if before is not None and count > before:
                known = self._tracked_names.get(entity_id, [])
                new = [n for n in names_now[entity_id] if n not in known]
                fresh += (new + ["17TRACK"] * (count - before))[: count - before]
        self._tracked, self._tracked_names = dict(reading.tracked), names_now
        self._tracked_today += fresh
        return fresh

    def _carrier_deliveries(self, reading: src.Reading) -> list[str]:
        """Mail and Packages' carriers whose delivered count grew since the last read."""
        if self._delivered_seen is None:
            self._delivered_seen = dict(reading.delivered)
            return []
        fresh = [name for name, count in reading.delivered.items()
                 for _ in range(max(0, count - self._delivered_seen.get(name, 0)))]
        self._delivered_seen = dict(reading.delivered)
        return fresh

    def _porch(self, reading: src.Reading) -> dict[str, Any] | None:
        if not reading.porch:
            return None
        source, since = min(reading.porch, key=lambda pair: pair[1] or self._clock())
        camera = next((s.camera for s, _ in reading.porch if s.camera), "")
        return {"since": since, "place": source.name, "camera": camera or None,
                "snapshot": snapshot_path(camera), "entity_id": source.entity_id}

    # --- alerts -------------------------------------------------------------------

    def _tag(self) -> str:
        from homeframe.core.locale import house_locale

        try:
            return house_locale(self._ctx.appearance.get())
        except Exception:  # noqa: BLE001 - no look saved yet: US English
            return "en-US"

    def _raise(self, key: str, title: str, message: str, **kw: Any) -> None:
        house = getattr(self._ctx, "house", None)
        self.raised.append((key, title, message))
        if house is None:
            return
        try:
            house.raise_alert(key=key, title=title, message=message, kind=KIND, **kw)
        except Exception:  # noqa: BLE001 - the line on the screens still says it
            log.exception("packages_alert_failed", key=key)

    def _clear(self, key: str) -> None:
        house = getattr(self._ctx, "house", None)
        if house is not None and key in getattr(house, "alerts", {}):
            self._spawn(house.dismiss(key, caller="packages"))

    def _alert_delivered(self, fresh: list[str]) -> None:
        tag = self._tag()
        names = sorted(set(fresh), key=fresh.index)
        self._raise(DELIVERED_KEY, words.counted(tag, "alert_delivered", len(fresh)),
                    words.names(tag, [n for n in names if n != "17TRACK"] or names),
                    seconds=DELIVERED_SECONDS)
        log.info("packages_delivered", count=len(fresh))

    def _dark(self, states: dict[str, Any]) -> bool:
        sun = (states.get(SUN) or {}).get("state")
        if sun in ("below_horizon", "above_horizon"):
            return sun == "below_horizon"
        hour = self._now().hour
        return hour >= DUSK_HOUR or hour < 5

    def _porch_alerts(self, reading: src.Reading, porch: dict[str, Any] | None,
                      settings: dict[str, Any], states: dict[str, Any]) -> None:
        on_now = {s.entity_id for s, _ in reading.porch}
        before, self._porch_seen = self._porch_seen, on_now
        if not on_now:
            self._reminded = set()
            if before:
                self._clear(PORCH_KEY)
            return
        tag = self._tag()
        camera = (porch or {}).get("camera") or ""
        place = (porch or {}).get("place") or ""
        if before is not None and on_now - before and settings["alert_porch"]:
            self._raise(PORCH_KEY, words.say(tag, "porch"), place, camera=camera)
            log.info("packages_at_the_door", camera=camera or None)
        if not settings["remind"] or before is None:
            return
        since = (porch or {}).get("since") or self._clock()
        there = self._clock() - since
        reason = ""
        minutes = settings["remind_after_minutes"]
        weather = (states.get(self._weather) or {}).get("state") if self._weather else None
        if "dusk" not in self._reminded and there >= SETTLED_SECONDS and self._dark(states):
            reason = "dusk"
        elif "rain" not in self._reminded and there >= SETTLED_SECONDS / 3 and weather in RAIN:
            reason = "rain"
        elif "while" not in self._reminded and minutes and there >= minutes * 60:
            reason = "while"
        if not reason:
            return
        self._reminded.add(reason)
        if reason == "while":
            hours = max(1, round(there / 3600))
            message = words.counted(tag, "reason_while", hours, hours=hours)
        else:
            message = words.say(tag, f"reason_{reason}")
        self._raise(PORCH_KEY, words.say(tag, "alert_still"), message, camera=camera,
                    severity="warn")
        log.info("packages_reminded", reason=reason)

    # --- telling the screens --------------------------------------------------------

    def _publish(self, view: dict[str, Any], *, clear: bool = False) -> dict[str, Any]:
        if clear:
            self._tracked = None
            self._delivered_seen = None
            if self._porch_seen:
                self._clear(PORCH_KEY)
            self._porch_seen = None
        if view == self._view:
            return view
        tv_before = words.line("en", self._view)
        self._view = view
        directives = getattr(self._ctx, "directives", None)
        if directives is not None:
            try:
                directives.send_all({"type": "packages", "packages": view})
            except Exception:  # noqa: BLE001 - a screen asks again on its own clock
                log.exception("packages_push_failed")
        if self.push_tvs is not None and words.line("en", view) != tv_before:
            self._spawn(self.push_tvs())
        return view

    def view(self) -> dict[str, Any]:
        """What the screens show now."""
        return dict(self._view) if self._view.get("on") else {"on": False}

    def tv_line(self, tag: str | None) -> dict[str, Any] | None:
        """The TV's line in its language, `{text, porch}`; None with nothing to say."""
        text = words.line(tag, self._view)
        return {"text": text, "porch": bool(self._view.get("porch"))} if text else None

    def brief_facts(self) -> dict[str, Any] | None:
        """For the morning brief: `{today, delivered, porch}`; None with nothing to say."""
        view = self._view
        if not view.get("on"):
            return None
        facts = {"today": view.get("today") or 0, "delivered": list(view.get("delivered") or []),
                 "porch": bool(view.get("porch"))}
        return facts if (facts["today"] or facts["delivered"] or facts["porch"]) else None

    def admin_view(self) -> dict[str, Any]:
        """For Household → Packages: the sources found, the settings, and the view."""
        try:
            found = self.found()
        except Exception:  # noqa: BLE001 - no registry yet: nothing found
            found = []
        settings = self.settings()
        ignored = set(settings["ignored"])
        everything = src.discover(self._entities(), frigate=self._frigate_names())
        return {
            "on": self.on(),
            "sources": [s.public() for s in found],
            "ignored": [s.public() for s in everything if s.entity_id in ignored],
            "settings": settings,
            "view": self.view(),
        }


def deliveries_of(ctx: Any) -> DeliveriesService:
    """The one service per context, made on first use (no wiring in AppContext)."""
    service = getattr(ctx, "_deliveries", None)
    if service is None:
        service = DeliveriesService(ctx)
        ctx._deliveries = service  # noqa: SLF001
    return service
