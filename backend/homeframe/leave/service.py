"""The leave-by's one provider (`leave_of(ctx)`): every screen asks here.

Every `TICK_SECONDS` (while the feature is on) it reads the household's own
calendars (each person's, People → their calendars, and the shared ones the
admin says who they are for, Appearance `calendar_goers`; at most every
`READ_SECONDS`), finds the events with a place in the next few hours, who is
going to each, and how long their drive is now (travel.py). The result is kept:

- **the walls and phones** ask `for_people(...)` (`GET /api/leave/here`) for the
  people that screen may show, the way the morning brief decides it
  (brief/assemble.py, who sees whose): its viewer, the people in its room,
  the kitchen's everyone in the morning, and anyone who shares their brief on
  every screen. Each item is restaged at the moment it is asked.
- **the TVs** get an alert chip for a leave-by that is "soon", and once more
  when it is "now": a TV in the person's room, or every TV for a person who
  shares their brief everywhere. A chip put away on the TV is not sent again
  (no nagging), and it is cleared when the leave-by goes. A traffic change
  of `RETELL_MINUTES` or more sends the chip again with the new time.

A person Home Assistant says is not home is not told to leave.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from typing import Any

from homeframe.core.calendar_read import get_events
from homeframe.core.logging import get_logger
from homeframe.leave import model
from homeframe.leave.travel import TravelTimes, ha_lookup

log = get_logger(__name__)

FEATURE = "event_leave_by"
#: How often the leave-bys are worked out again (the drive, the stage).
TICK_SECONDS = 60
#: How often the calendars are read again.
READ_SECONDS = 5 * 60
#: How long a read may take before going without it.
READ_TIMEOUT = 10.0
#: A drive that changed by this much is told to the TVs again.
RETELL_MINUTES = 3
#: The stages a TV hears of.
TV_STAGES = ("soon", "now")

Fetch = Callable[[list[str], datetime, datetime], Awaitable[list[dict[str, Any]]]]
Send = Callable[[str, dict[str, Any]], Awaitable[bool]]


def _first(name: str) -> str:
    first = (name.split() or [""])[0]
    return first[:1].upper() + first[1:]


class LeaveService:
    def __init__(
        self,
        ctx: Any,
        *,
        fetch: Fetch | None = None,
        now: Callable[[], datetime] | None = None,
        travel: TravelTimes | None = None,
        tvs: Callable[[], list[dict[str, Any]]] | None = None,
        send: Send | None = None,
        held: Callable[[str, str], bool] | None = None,
        enabled: Callable[[], bool] | None = None,
    ) -> None:
        self._ctx = ctx
        self._fetch = fetch or (lambda cals, start, end: get_events(ctx.ha, cals, start, end))
        self._now = now or (lambda: datetime.now().astimezone())
        ha = getattr(ctx, "ha", None)
        self._travel = travel or TravelTimes(lookup=ha_lookup(ha) if ha is not None else None)
        self._tvs = tvs or _tv_rows
        self._send = send or _tv_send
        self._held = held or _tv_holds
        self._enabled = enabled or self._feature_on
        self._events: list[dict[str, Any]] = []
        self._read_for: tuple[str, ...] | None = None
        self._read_at: datetime | None = None
        self.items: list[dict[str, Any]] = []
        # What each TV was told: tv id -> chip key -> (stage, at_ms).
        self._told: dict[str, dict[str, tuple[str, int]]] = {}
        self._task: asyncio.Task | None = None
        self._lock = asyncio.Lock()

    # --- reading ------------------------------------------------------------------

    def _feature_on(self) -> bool:
        from homeframe.features.gates import feature_on

        try:
            return feature_on(self._ctx, FEATURE)
        except Exception:  # noqa: BLE001 - a house whose switches cannot be read is not nagged
            return False

    def _people(self) -> list[Any]:
        try:
            return [p for p in self._ctx.people.list() if p.entity_id.startswith("person.")]
        except Exception:  # noqa: BLE001
            return []

    def _brief(self) -> Any:
        from homeframe.brief.service import BriefService

        return BriefService(self._ctx, now=self._now)

    def _state(self, entity_id: str | None) -> dict[str, Any] | None:
        if not entity_id:
            return None
        try:
            return self._ctx.states.get(entity_id)
        except Exception:  # noqa: BLE001
            return None

    def _away(self, entity_id: str) -> bool:
        """Home Assistant says they are out (already gone); unknown is not away."""
        state = str((self._state(entity_id) or {}).get("state") or "").strip().lower()
        return bool(state) and state not in ("home", "unknown", "unavailable")

    def _hide(self) -> list[str]:
        try:
            return list(self._ctx.appearance.get().calendar_hide)
        except Exception:  # noqa: BLE001
            return []

    def _shared(self) -> dict[str, Any]:
        """The shared calendars and who each is for (Appearance `calendar_goers`, #365)."""
        try:
            return dict(self._ctx.appearance.get().calendar_goers)
        except Exception:  # noqa: BLE001
            return {}

    async def _read(self, calendars: list[str], now: datetime) -> None:
        fresh = (
            self._read_for == tuple(calendars)
            and self._read_at is not None
            and now - self._read_at < timedelta(seconds=READ_SECONDS)
        )
        if fresh:
            return
        if not calendars:
            self._events, self._read_for, self._read_at = [], (), now
            return
        try:
            events = await asyncio.wait_for(
                self._fetch(calendars, now - timedelta(hours=1), now + model.LOOKAHEAD),
                READ_TIMEOUT,
            )
        except Exception as exc:  # noqa: BLE001 - the last read still answers
            log.info("leave_calendars_unread", error=str(exc) or type(exc).__name__)
            return
        self._events, self._read_for, self._read_at = list(events), tuple(calendars), now

    # --- working it out -------------------------------------------------------------

    async def refresh(self) -> list[dict[str, Any]]:
        """Work everyone's leave-bys out now."""
        async with self._lock:
            if not self._enabled():
                self.items = []
                return self.items
            now = self._now()
            people = self._people()
            brief = self._brief()
            await brief.hold(people)
            shared = self._shared()
            calendars = list(dict.fromkeys(
                [*(c for p in people for c in p.own_calendars), *shared]
            ))
            await self._read(calendars, now)
            goers = []
            for p in people:
                full = brief.name(p.entity_id, p).strip()
                first = _first(full)
                goers.append(model.Goer(
                    entity_id=p.entity_id,
                    name=first,
                    words=tuple(dict.fromkeys(w for w in (first, full) if w)),
                    calendars=tuple(p.own_calendars),
                ))
            # The house's shared calendars count as theirs where the admin says so (#365).
            goers = model.with_shared(goers, shared)
            records = {p.entity_id: p for p in people}
            names = {g.entity_id: g.name for g in goers}
            out: list[dict[str, Any]] = []
            for event in model.upcoming(self._events, now, self._hide()):
                for entity_id in model.goers(event, goers):
                    if self._away(entity_id):
                        continue
                    record = records.get(entity_id)
                    drive = await self._travel.minutes_for(record, event, self._state)
                    if drive is None:
                        continue
                    minutes, source = drive
                    leave = model.item(
                        event, entity_id=entity_id, name=names.get(entity_id, ""),
                        minutes=minutes, source=source, now=now,
                    )
                    if leave is not None:
                        out.append(leave)
            out.sort(key=lambda leave: leave["at_ms"])
            self.items = out
            return out

    def for_people(self, entity_ids: list[str]) -> list[dict[str, Any]]:
        """The leave-bys of these people as they stand now, soonest first."""
        wanted = set(entity_ids)
        now = self._now()
        out = []
        for leave in self.items:
            if leave["person"] not in wanted:
                continue
            again = model.restage(leave, now)
            if again is not None:
                out.append(again)
        return out

    # --- who sees whose ----------------------------------------------------------------

    def _sharers(self) -> list[str]:
        return [p.entity_id for p in self._people() if p.brief.everywhere]

    def people_for_panel(self, panel: Any) -> list[str]:
        """The people a wall or the tablet may show the leave-by of."""
        from homeframe.panels.personal import owner

        account = owner(self._ctx, panel)
        if account is not None:
            return self.people_for_user(account)
        brief = self._brief()
        here = brief.shown_here(getattr(panel, "room_id", None), viewer=brief.panel_viewer(panel))
        return list(dict.fromkeys([*here, *self._sharers()]))

    def people_for_user(self, user: Any) -> list[str]:
        """A phone's: its own person; an account with no person, those who share everywhere."""
        entity_id = getattr(user, "person_entity_id", None)
        return [entity_id] if entity_id else self._sharers()

    # --- the TVs ------------------------------------------------------------------------

    def _tv_targets(self, rows: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
        """Each person's TVs: those in their room, or every one when they share everywhere."""
        rooms = self._brief().rooms()
        sharers = set(self._sharers())
        out: dict[str, list[dict[str, Any]]] = {}
        for entity_id in {leave["person"] for leave in self.items}:
            room = rooms.get(entity_id)
            out[entity_id] = [
                row for row in rows if entity_id in sharers or (room and row.get("room") == room)
            ]
        return out

    def _words(self, leave: dict[str, Any], row: dict[str, Any]) -> tuple[str, str]:
        from homeframe.core.locale import hour12, house_locale
        from homeframe.leave.words import chip
        from homeframe.models.appearance import Appearance

        config = row.get("config") or {}
        screen = config.get("locale") if isinstance(config, dict) else None
        try:
            look = self._ctx.appearance.get()
            tag = house_locale(look, screen=screen)
            twelve = hour12(look, tag)
        except Exception:  # noqa: BLE001 - the house's look unread: its defaults
            look = Appearance()
            tag = house_locale(look, screen=screen)
            twelve = hour12(look, tag)
        return chip(leave, tag, hour12=twelve, zone=self._now().tzinfo)

    async def tell_tvs(self) -> None:
        """Chips for "soon" and "now", once a stage; gone when the leave-by is."""
        if not self.items and not self._told:
            return
        now = self._now()
        rows = self._tvs()
        targets = self._tv_targets(rows)
        wanted: dict[str, dict[str, tuple[dict[str, Any], dict[str, Any]]]] = {}
        for leave in self.items:
            if leave["stage"] not in TV_STAGES:
                continue
            for row in targets.get(leave["person"], []):
                wanted.setdefault(row["id"], {})[leave["key"]] = (leave, row)
        for tv_id, told in list(self._told.items()):
            for key in list(told):
                if key in wanted.get(tv_id, {}):
                    continue
                del told[key]
                if self._held(tv_id, key):
                    await self._send(tv_id, _command("clear_alert", {"key": key}))
            if not told:
                del self._told[tv_id]
        for tv_id, chips in wanted.items():
            told = self._told.setdefault(tv_id, {})
            for key, (leave, row) in chips.items():
                before = told.get(key)
                if before is not None:
                    stage, at_ms = before
                    moved = abs(leave["at_ms"] - at_ms) >= RETELL_MINUTES * 60_000
                    if stage == leave["stage"] and not moved:
                        continue
                    if not self._held(tv_id, key):
                        # Put away on the TV: it stays away.
                        told[key] = (leave["stage"], leave["at_ms"])
                        continue
                title, message = self._words(leave, row)
                left = leave["at_ms"] / 1000 + model.GRACE.total_seconds() - now.timestamp()
                sent = await self._send(tv_id, _command("show_alert", {
                    "key": key, "kind": "info", "title": title, "message": message,
                    "camera": "", "seconds": max(60, int(left)), "actions": [],
                }))
                if sent:
                    told[key] = (leave["stage"], leave["at_ms"])

    # --- the loop ------------------------------------------------------------------------

    async def tick(self) -> None:
        try:
            await self.refresh()
            await self.tell_tvs()
        except Exception:  # noqa: BLE001 - the loop must not die
            log.exception("leave_tick_failed")

    async def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def _run(self) -> None:
        while True:
            await self.tick()
            await asyncio.sleep(TICK_SECONDS)


def _command(action: str, data: dict[str, Any]) -> dict[str, Any]:
    return {"type": "command", "id": uuid.uuid4().hex[:12], "action": action, "data": data}


def _tv_rows() -> list[dict[str, Any]]:
    try:
        from homeframe.tv import store as tv_store

        rows = tv_store.q("select id, room, config from tvs")
    except Exception:  # noqa: BLE001 - no TV store is no TVs
        return []
    out = []
    for row in rows:
        try:
            config = json.loads(row.get("config") or "{}")
        except (TypeError, ValueError):
            config = {}
        out.append({"id": row["id"], "room": row.get("room"), "config": config})
    return out


async def _tv_send(tv_id: str, message: dict[str, Any]) -> bool:
    from homeframe.tv.pubsub import hub

    return await hub.send(tv_id, message)


def _tv_holds(tv_id: str, key: str) -> bool:
    from homeframe.tv.pubsub import hub

    return hub.chip(tv_id, key) is not None


def leave_of(ctx: Any) -> LeaveService:
    """The one provider per context, made on first use (no wiring in AppContext)."""
    service = getattr(ctx, "_leave", None)
    if service is None:
        service = LeaveService(ctx)
        ctx._leave = service  # noqa: SLF001
    return service
