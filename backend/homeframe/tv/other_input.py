"""Alerts while a TV is on another input (#340): a console, a cable box, another HDMI device.

A TV chip (`show_alert`) is drawn by the Homeframe app on the TV's box. While the set
shows another input, that chip is on a picture nobody sees, and a doorbell reached only
the phones. Each TV can now name where its alerts go while Homeframe isn't the picture
(its config's `other_input`, edited on the admin's TV page):

    other_input: {
      enabled: bool,
      entity: "",          # optional: a Home Assistant entity that says the source
      attribute: "",       # read this attribute ("source" of a media_player); "" its state
      values: [],          # what that value is when another source is on...
      match: "other",      # ...or, "homeframe": the values of Homeframe's own input,
                           #    and anything else is another source
      notify: [],          # notify entities or notify services (a webOS TV's pop-up)
      speaker: "",         # media_player.* (said by tts.speak) or assist_satellite.*
      tts: "",             # the tts entity for a media player ("": the first one)
      flash: [],           # light.* flashed briefly, for urgent alerts only
      phones: [],          # person.* whose phones are told (messages/, deliver=phone)
      non_urgent: "hold",  # hold | phones | popup: what a non-urgent alert does
    }

**Is Homeframe the picture?** (`picture`), per TV, when an alert is sent to it:

1. The set is known to be off (tv/screen_watch.py `current` False): "off", nobody to tell.
2. The entity, when set and Home Assistant has it: a media_player that is off is "off";
   a value that means another source is "other". Homeframe's own input goes on to 3.
3. The app is connected and awake: "homeframe". Its chip shows (over another app on the
   same box too: the app draws over other apps, and tv/acks.py brings it up when not).
4. The app is asleep or not connected but the set is on (screen_watch says so): the set
   shows something else, "other". A Google TV box that slept while a console plays.
5. Anything else: "unknown", nothing sent (most likely the set is off).

Only "other" uses the fallbacks, so a TV showing Homeframe never gets the same alert
twice. **By level** (`urgent`, the house_alert severities): `alert` / `critical`, or the
kinds that are always urgent (doorbell, smoke, leak), go to every target chosen; any other
alert goes where `non_urgent` says: nowhere (held: the chip waits on the TV for when
Homeframe is back), the phones, or only the TV pop-up (`popup`). The speaker and the
lights are never used for a non-urgent one.

Each target hears an alert once (`REPEAT_S`), however many TVs in the room have it, and
again only once it was cleared and raised again.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable, Iterable
from typing import Any

from homeframe.core.errors import Invalid
from homeframe.core.logging import get_logger

log = get_logger(__name__)

#: The config key.
KEY = "other_input"
MATCHES = ("other", "homeframe")
NON_URGENT = ("hold", "phones", "popup")
#: Kinds that are urgent whatever their severity.
URGENT_KINDS = frozenset({"doorbell", "smoke", "leak"})
#: house_alert's severities (and the panels' `critical`) that are urgent.
URGENT_SEVERITIES = frozenset({"alert", "critical"})
#: One target hears one alert once in this long, unless it was cleared in between.
REPEAT_S = 600.0
#: The caller every fallback call is made as (ha/service.py's audit trail).
CALLER = "tv:other-input"
#: A media player in these states is off (as tv/screen_watch.py reads one).
_OFF = {"off", "unavailable", "standby"}
_MAX_LIST = 16
_MAX_TEXT = 255

DEFAULT: dict[str, Any] = {
    "enabled": False,
    "entity": "",
    "attribute": "",
    "values": [],
    "match": "other",
    "notify": [],
    "speaker": "",
    "tts": "",
    "flash": [],
    "phones": [],
    "non_urgent": "hold",
}


# --- the setting ---------------------------------------------------------------------


def _text(value: Any, field: str) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise Invalid(f"other_input.{field} must be text")
    return value.strip()[:_MAX_TEXT]


def _entity(value: Any, field: str, domains: Iterable[str] | None = None) -> str:
    entity = _text(value, field)
    if not entity:
        return ""
    domain, _, rest = entity.partition(".")
    if not rest or (domains is not None and domain not in domains):
        wanted = " or ".join(f"{d}.*" for d in domains) if domains else "an entity id"
        raise Invalid(f"other_input.{field} must be {wanted}")
    return entity


def _entities(value: Any, field: str, domains: Iterable[str]) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, list):
        raise Invalid(f"other_input.{field} must be a list")
    out = [_entity(v, field, domains) for v in value]
    out = list(dict.fromkeys(e for e in out if e))
    if len(out) > _MAX_LIST:
        raise Invalid(f"other_input.{field}: at most {_MAX_LIST}")
    return out


def clean(value: Any) -> dict[str, Any] | None:
    """The `other_input` setting as stored; None takes it away. Invalid for a wrong shape."""
    if value is None:
        return None
    if not isinstance(value, dict):
        raise Invalid("other_input must be an object")
    enabled = value.get("enabled", False)
    if not isinstance(enabled, bool):
        raise Invalid("other_input.enabled must be true or false")
    match = value.get("match") or "other"
    if match not in MATCHES:
        raise Invalid(f"other_input.match must be one of {', '.join(MATCHES)}")
    non_urgent = value.get("non_urgent") or "hold"
    if non_urgent not in NON_URGENT:
        raise Invalid(f"other_input.non_urgent must be one of {', '.join(NON_URGENT)}")
    raw_values = value.get("values") or []
    if not isinstance(raw_values, list) or not all(isinstance(v, str) for v in raw_values):
        raise Invalid("other_input.values must be a list of text")
    values = list(dict.fromkeys(v.strip()[:_MAX_TEXT] for v in raw_values if v.strip()))
    if len(values) > _MAX_LIST:
        raise Invalid(f"other_input.values: at most {_MAX_LIST}")
    return {
        "enabled": enabled,
        "entity": _entity(value.get("entity"), "entity"),
        "attribute": _text(value.get("attribute"), "attribute"),
        "values": values,
        "match": match,
        "notify": _entities(value.get("notify"), "notify", ("notify",)),
        "speaker": _entity(value.get("speaker"), "speaker", ("media_player", "assist_satellite")),
        "tts": _entity(value.get("tts"), "tts", ("tts",)),
        "flash": _entities(value.get("flash"), "flash", ("light",)),
        "phones": _entities(value.get("phones"), "phones", ("person",)),
        "non_urgent": non_urgent,
    }


def setting_of(cfg: dict[str, Any]) -> dict[str, Any] | None:
    """A TV config's setting when it is on, else None."""
    raw = cfg.get(KEY) if isinstance(cfg, dict) else None
    if not isinstance(raw, dict) or raw.get("enabled") is not True:
        return None
    return {**DEFAULT, **raw}


# --- deciding -------------------------------------------------------------------------


def says_other(setting: dict[str, Any], entity_state: dict[str, Any] | None) -> bool | None:
    """What the chosen entity says: True another source, False Homeframe's input; None
    when there is no entity, no values to match, or no word from it."""
    entity = setting.get("entity") or ""
    if not entity or not isinstance(entity_state, dict):
        return None
    attribute = setting.get("attribute") or ""
    if attribute:
        value = (entity_state.get("attributes") or {}).get(attribute)
    else:
        value = entity_state.get("state")
    if value is None or str(value) in ("unknown", "unavailable", ""):
        return None
    listed = {str(v).casefold() for v in setting.get("values") or []}
    if not listed:
        return None
    found = str(value).strip().casefold() in listed
    return found if setting.get("match", "other") == "other" else not found


def picture(
    setting: dict[str, Any],
    *,
    online: bool,
    state: dict[str, Any],
    set_on: bool | None,
    entity_state: dict[str, Any] | None = None,
) -> str:
    """What the TV shows: "homeframe", "other", "off" or "unknown" (see the module)."""
    if set_on is False:
        return "off"
    entity = setting.get("entity") or ""
    if entity.startswith("media_player.") and isinstance(entity_state, dict) \
            and entity_state.get("state") in _OFF:
        return "off"
    if says_other(setting, entity_state) is True:
        return "other"
    if online and state.get("awake") is not False:
        return "homeframe"
    if set_on is True:
        return "other"
    return "unknown"


def urgent(data: dict[str, Any], severity: str = "") -> bool:
    """Whether a chip's alert is urgent: its severity (or the held alert's), or its kind."""
    level = str(data.get("severity") or severity or "").lower()
    return level in URGENT_SEVERITIES or str(data.get("kind") or "").lower() in URGENT_KINDS


def targets(setting: dict[str, Any], is_urgent: bool) -> list[tuple[str, str]]:
    """(kind, target) for an alert at this level: notify, speaker, flash, phone."""
    notify = [("notify", n) for n in setting.get("notify") or []]
    phones = [("phone", p) for p in setting.get("phones") or []]
    if is_urgent:
        speaker = [("speaker", setting["speaker"])] if setting.get("speaker") else []
        flash = [("flash", light) for light in setting.get("flash") or []]
        return notify + speaker + flash + phones
    chosen = setting.get("non_urgent") or "hold"
    if chosen == "phones":
        return phones
    if chosen == "popup":
        return notify
    return []


def words_of(data: dict[str, Any]) -> tuple[str, str]:
    """(title, the line said) for a chip: its title, and its message when it adds one."""
    title = str(data.get("title") or data.get("key") or "Homeframe").strip()[:200]
    message = str(data.get("message") or "").strip()[:300]
    kind = str(data.get("kind") or "").lower()
    line = title
    if message and message.casefold() not in title.casefold() and message.lower() != kind:
        line = f"{title}. {message}"
    return title, line


def _alert_key(data: dict[str, Any]) -> str:
    from homeframe.tv.pubsub import chip_key

    # A doorbell's words-only chip is the same ring as its camera chip.
    return chip_key(data).removesuffix("-words")


# --- sending --------------------------------------------------------------------------

EntityState = Callable[[str], Awaitable[dict[str, Any] | None]]


class OtherInput:
    """Sends a TV's alerts to its fallbacks while Homeframe isn't the picture."""

    def __init__(
        self,
        ctx: Any,
        *,
        clock: Callable[[], float] = time.monotonic,
        tv_row: Callable[[str], dict[str, Any] | None] | None = None,
        online: Callable[[str], bool] | None = None,
        set_on: Callable[[str], bool | None] | None = None,
        entity_state: EntityState | None = None,
    ) -> None:
        self._ctx = ctx
        self._clock = clock
        self._tv_row = tv_row or _tv_row
        self._online = online or _online
        self._set_on = set_on or _set_on
        self._entity_state = entity_state or _held_state(ctx)
        # (target kind, target, alert key) -> when it was told.
        self._told: dict[tuple[str, str, str], float] = {}
        self._tasks: set[asyncio.Task] = set()
        #: What was sent, newest last: for the tests and the log.
        self.sent: list[dict[str, Any]] = []

    # The hub's `after_command` (tv/server.py): each command a broadcast was for.
    def after_command(self, tv_id: str, message: dict[str, Any], delivered: bool) -> None:
        action = message.get("action")
        data = message.get("data") if isinstance(message.get("data"), dict) else {}
        if action == "clear_alert":
            self.cleared(_alert_key(data))
        elif action == "show_alert":
            self.consider(tv_id, data)

    def cleared(self, key: str) -> None:
        for told in [k for k in self._told if k[2] == key]:
            del self._told[told]

    def consider(self, tv_id: str, data: dict[str, Any]) -> None:
        """An alert chip for this TV: sent on to its fallbacks if it needs them (a task)."""
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        task = loop.create_task(self.handle(tv_id, data))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def handle(self, tv_id: str, data: dict[str, Any]) -> list[tuple[str, str]]:
        """Decide and send; the (kind, target) pairs told. Never raises."""
        try:
            return await self._handle(tv_id, data)
        except Exception:  # noqa: BLE001 - the chip went to the TV regardless
            log.exception("tv_other_input_failed", tv=tv_id)
            return []

    async def _handle(self, tv_id: str, data: dict[str, Any]) -> list[tuple[str, str]]:
        row = self._tv_row(tv_id)
        if not row:
            return []
        setting = setting_of(row.get("config") or {})
        if setting is None:
            return []
        entity = setting.get("entity") or ""
        entity_state = await self._entity_state(entity) if entity else None
        seen = picture(
            setting,
            online=self._online(tv_id),
            state=row.get("state") or {},
            set_on=self._set_on(tv_id),
            entity_state=entity_state,
        )
        if seen != "other":
            log.debug("tv_other_input_not_needed", tv=tv_id, picture=seen)
            return []
        key = _alert_key(data)
        is_urgent = urgent(data, self._held_severity(str(data.get("key") or "")))
        now = self._clock()
        self._told = {k: t for k, t in self._told.items() if now - t < REPEAT_S}
        told: list[tuple[str, str]] = []
        title, line = words_of(data)
        for kind, target in targets(setting, is_urgent):
            if (kind, target, key) in self._told:
                continue
            self._told[(kind, target, key)] = now
            if await self._send(kind, target, setting, title, line, is_urgent):
                told.append((kind, target))
                self.sent.append({"tv": tv_id, "key": key, "kind": kind, "target": target})
        log.info("tv_other_input_alert", tv=tv_id, key=key, urgent=is_urgent,
                 told=[f"{k}:{t}" for k, t in told])
        return told

    def _held_severity(self, key: str) -> str:
        """The severity of the house alert this chip is for (a chip from Home Assistant
        names only its kind)."""
        house = getattr(self._ctx, "house", None)
        alert = getattr(house, "alerts", {}).get(key) if house is not None else None
        return str(getattr(alert, "severity", "") or "")

    async def _send(self, kind: str, target: str, setting: dict[str, Any], title: str,
                    line: str, is_urgent: bool) -> bool:
        try:
            if kind == "notify":
                return await self._notify(target, title, line)
            if kind == "speaker":
                from homeframe.moments.doorbell import speak

                why = await speak(self._ctx, target, setting.get("tts") or "", line,
                                  caller=CALLER, what="other-input")
                return why is None
            if kind == "flash":
                return await self._call("light", "turn_on", {"flash": "short"},
                                        {"entity_id": target})
            if kind == "phone":
                from homeframe.messages.service import messages_of

                messages_of(self._ctx).send(text=line, person=target, deliver="phone",
                                            hours=1, urgent=is_urgent, sender="Homeframe")
                return True
        except Exception as exc:  # noqa: BLE001 - one target is not the others
            log.info("tv_other_input_target_failed", kind=kind, target=target,
                     error=str(exc)[:200])
        return False

    async def _notify(self, target: str, title: str, line: str) -> bool:
        """A notify entity (`notify.send_message`) or a notify service, as Home Assistant
        has it: LG webOS's `notify.<tv>` shows a pop-up over any input."""
        name = target.removeprefix("notify.")
        registry = getattr(self._ctx, "registry", None)
        services = (getattr(registry, "services", None) or {}).get("notify") or ()
        get_entity = getattr(registry, "get_entity", None)
        is_entity = name not in services and get_entity is not None \
            and get_entity(target) is not None
        if is_entity:
            return await self._call("notify", "send_message",
                                    {"title": title, "message": line}, {"entity_id": target})
        return await self._call("notify", name, {"title": title, "message": line}, None)

    async def _call(self, domain: str, service: str, data: dict[str, Any],
                    target: dict[str, Any] | None) -> bool:
        services = getattr(self._ctx, "services", None)
        if services is None:
            return False
        result = await services.call(domain, service, service_data=data, target=target,
                                     caller=CALLER)
        if not getattr(result, "ok", False):
            log.info("tv_other_input_call_failed", service=f"{domain}.{service}",
                     error=str(getattr(result, "error", ""))[:200])
            return False
        return True


def _tv_row(tv_id: str) -> dict[str, Any] | None:
    from homeframe.tv import store as db

    rows = db.q("select * from tvs where id = ?", tv_id)
    return db.tv_row(rows[0]) if rows else None


def _online(tv_id: str) -> bool:
    from homeframe.tv.pubsub import hub

    return hub.online(tv_id)


def _set_on(tv_id: str) -> bool | None:
    from homeframe.tv import screen_watch

    return screen_watch.current.get(tv_id)


def _held_state(ctx: Any) -> EntityState:
    """An entity's full state from the live state store, streaming from the first ask."""
    held: set[str] = set()

    async def state(entity_id: str) -> dict[str, Any] | None:
        states = getattr(ctx, "states", None)
        ha = getattr(ctx, "ha", None)
        if states is None or not getattr(ha, "is_connected", False):
            return None
        if entity_id not in held:
            await states.acquire([entity_id], wait_timeout=0.5)
            held.add(entity_id)
        return states.get(entity_id)

    return state
