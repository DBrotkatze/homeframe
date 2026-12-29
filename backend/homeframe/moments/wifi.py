"""The guests' Wi-Fi on the screens (#142, #351; docs/help/guest-wifi.md).

A card with the guest network's name, a code a phone's camera joins with,
and (where the screen may show it) the password in words. It is the
`guest_wifi` feature: off until the admin saves a network, which switches it
on (features/gates.py `switch_on_use`).

**Where it shows.** Only where the admin put it, so a screen by the front
door never offers the house's Wi-Fi to whoever stands outside: every Guest
screen (the `guest_wifi` moment switch, on unless turned off), and the
screens the admin ticks (`screens`), and the TVs the admin ticks (`tvs`,
Homeframe for TV's Wi-Fi screen, asked over the TV's socket: tv/ha_proxy.py
`tv_wifi`). Nowhere else: a board's Guest Wi-Fi
tile on any other screen is not drawn, and its card is a 404.

**The password in words.** The code carries the password, so anyone whose
phone reads it can see it; the words are for the guest whose laptop has no
camera. A screen with a Kid or Guest profile shows the code and the name and
not the password, unless the admin chooses `words: everyone`: a child's
friends and a guest's visitors read a wall too, and the password said out
loud from a picture of the wall is the one that travels. Every other
screen (Adult, Admin, Simple, none) shows the words.

**Where the password lives.** Typed in the admin, it is the secret store's
(`wifi_password`, encrypted at rest, never in the JSON backup, never in a
log line, never sent back to the admin). Or it is read from a Home Assistant
entity (`source_entity`: a sensor, an `input_text` or a `text`) when the
card opens, so a password the router rotates is the current one; the typed
one, if any, stands in while the entity has no value. This module's record
holds only which screens, the words choice and the entity's id.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from homeframe.core.logging import get_logger
from homeframe.ha.entity_ids import validate_entity_ids
from homeframe.moments import house
from homeframe.moments import settings as moment_settings
from homeframe.storage.json_store import RecordNotFound, StorageError

log = get_logger(__name__)

FEATURE = "guest_wifi"
RECORD_ID = "guest_wifi"
#: What a rotating password can be read from.
SOURCE_DOMAINS = ("sensor", "input_text", "text")
#: The profiles whose screens show the code but not the password in words.
CODE_ONLY_PROFILES = frozenset({"kid", "guest"})
MAX_SCREENS = 64
_PANEL_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
#: A WPA passphrase is 8 to 63 characters; 64 is the raw hex key.
_MAX_PASSWORD = 64


class WifiSettings(BaseModel):
    #: The screens (panel ids) that show it besides every Guest screen.
    screens: list[str] = Field(default_factory=list, max_length=MAX_SCREENS)
    #: Who sees the password in words: `household` (not Kid or Guest screens)
    #: or `everyone` (every screen that shows the card).
    words: Literal["household", "everyone"] = "household"
    #: A Home Assistant entity whose state is the password; empty: the typed one.
    source_entity: str = Field(default="", max_length=255)
    #: The TVs (their ids) that show it: Homeframe for TV's Wi-Fi screen.
    tvs: list[str] = Field(default_factory=list, max_length=MAX_SCREENS)
    #: The network does not announce its name (the code's `H:true`).
    hidden: bool = False

    @field_validator("screens", "tvs")
    @classmethod
    def _screens(cls, values: list[str]) -> list[str]:
        out = list(dict.fromkeys(v.strip() for v in values if v.strip()))
        for value in out:
            if not _PANEL_ID.match(value):
                raise ValueError(f"{value!r} is not a screen")
        return out

    @field_validator("source_entity")
    @classmethod
    def _source(cls, value: str) -> str:
        value = value.strip()
        if not value:
            return value
        validate_entity_ids([value])
        if value.split(".", 1)[0] not in SOURCE_DOMAINS:
            raise ValueError("The password can come from a sensor, an input_text or a text entity.")
        return value


def _collection(ctx: Any) -> Any:
    return ctx.store.collection(moment_settings.COLLECTION,
                                current_version=moment_settings.SCHEMA_VERSION)


def load(ctx: Any) -> WifiSettings:
    try:
        record = _collection(ctx).get(RECORD_ID)
    except RecordNotFound:
        return WifiSettings()
    except (StorageError, AttributeError) as exc:
        log.error("guest_wifi_settings_unreadable", error=str(exc)[:200])
        return WifiSettings()
    try:
        return WifiSettings.model_validate({k: v for k, v in record.items() if k != "id"})
    except ValueError as exc:
        log.error("guest_wifi_settings_invalid", error=str(exc)[:200])
        return WifiSettings()


def save(ctx: Any, settings: WifiSettings) -> WifiSettings:
    _collection(ctx).put(RECORD_ID, {"id": RECORD_ID, **settings.model_dump(mode="json")})
    log.info("guest_wifi_settings_saved", screens=len(settings.screens), tvs=len(settings.tvs),
             words=settings.words, hidden=settings.hidden,
             from_entity=bool(settings.source_entity))
    return settings


# --- on or off ---------------------------------------------------------------------------


def feature_on(ctx: Any) -> bool:
    """Whether the feature is switched on. A house that set its guests' Wi-Fi
    before the feature had a switch (#142) has it switched on, once: an
    upgrade takes nothing away. A switch the admin set, either way, stays."""
    from homeframe.features import gates

    try:
        board = gates.gates_for(ctx)
        if FEATURE not in board.switches() and moment_settings.wifi(ctx) is not None:
            gates.switch_on_use(ctx, FEATURE, True)
        return gates.feature_on(ctx, FEATURE)
    except Exception as exc:  # noqa: BLE001 - no switches readable: no card
        log.debug("guest_wifi_feature_unknown", error=str(exc)[:200])
        return False


def configured(ctx: Any, settings: WifiSettings | None = None) -> bool:
    """A network is set, and a password with it unless it is open."""
    details = moment_settings.wifi(ctx)
    if details is None:
        return False
    settings = settings or load(ctx)
    return (details["security"] == "nopass" or bool(details["password"])
            or bool(settings.source_entity))


# --- which screen shows what ---------------------------------------------------------------


@dataclass(frozen=True)
class View:
    #: The password in words beside the code.
    words: bool


def _view(ctx: Any, policies: list[Any], chosen: bool) -> View | None:
    """A screen's or a TV's card from its profiles: every Guest one (unless
    the moment switch is off) and the ones the admin ticked."""
    guest = any(p.profile == "guest" and not p.ended for p in policies)
    if not chosen and not (guest and moment_settings.load(ctx).guest_wifi):
        return None
    code_only = any(p.profile in CODE_ONLY_PROFILES for p in policies)
    return View(words=not code_only or load(ctx).words == "everyone")


def _policies(ctx: Any, key: str) -> list[Any]:
    permissions = getattr(ctx, "permissions", None)
    return permissions.screen_policies(key) if permissions is not None else []


def view_for_screen(ctx: Any, panel_id: str | None) -> View | None:
    """What this wall or tablet shows: None for no card at all."""
    if not panel_id or not feature_on(ctx):
        return None
    settings = load(ctx)
    if not configured(ctx, settings):
        return None
    return _view(ctx, _policies(ctx, f"panel:{panel_id}"), panel_id in settings.screens)


def view_for_tv(ctx: Any, tv_id: str | None) -> View | None:
    """What this TV's Wi-Fi screen shows: None for no Wi-Fi screen. A Kid or
    Guest TV shows the code and not the password, as a wall does."""
    if not tv_id or not feature_on(ctx):
        return None
    settings = load(ctx)
    if not configured(ctx, settings):
        return None
    return _view(ctx, _policies(ctx, f"tv:{tv_id}"), tv_id in settings.tvs)


def _entity_password(ctx: Any, entity_id: str) -> str:
    state = house.state_of(ctx, entity_id)
    value = str((state or {}).get("state") or "").strip()
    if value in ("unknown", "unavailable") or len(value) > _MAX_PASSWORD:
        return ""
    return value


async def current_password(ctx: Any, settings: WifiSettings, typed: str) -> str:
    """The password now: the entity's, when one is chosen and has a value,
    else the typed one. Never logged."""
    entity_id = settings.source_entity
    if not entity_id:
        return typed
    value = _entity_password(ctx, entity_id)
    states = getattr(ctx, "states", None)
    if not value and states is not None:
        # Nothing on a screen holds the entity, so it may not be subscribed:
        # hold it for the read (the wait is bounded, ha/states.py).
        try:
            await states.acquire([entity_id])
            try:
                value = _entity_password(ctx, entity_id)
            finally:
                await states.release([entity_id])
        except Exception as exc:  # noqa: BLE001 - no Home Assistant: the typed one
            log.debug("guest_wifi_entity_unread", entity=entity_id, error=type(exc).__name__)
    return value or typed


async def _card(ctx: Any, view: View | None) -> dict[str, Any] | None:
    details = moment_settings.wifi(ctx) if view is not None else None
    if view is None or details is None:
        return None
    settings = load(ctx)
    password = ""
    if details["security"] != "nopass":
        password = await current_password(ctx, settings, details["password"])
        if not password:
            return None
    joined = {**details, "password": password, "hidden": settings.hidden}
    card: dict[str, Any] = {"ssid": details["ssid"], "security": details["security"],
                            "qr": moment_settings.wifi_qr_text(joined), "words": view.words}
    if settings.hidden:
        card["hidden"] = True
    if view.words and password:
        card["password"] = password
    return card


async def card_for_screen(ctx: Any, panel_id: str | None) -> dict[str, Any] | None:
    """The card this screen opens: name, security, the code's text, whether
    it shows the password in words, and the password only where it does."""
    return await _card(ctx, view_for_screen(ctx, panel_id))


async def card_for_tv(ctx: Any, tv_id: str | None) -> dict[str, Any] | None:
    """The card a TV's Wi-Fi screen draws, as a wall's (`card_for_screen`)."""
    return await _card(ctx, view_for_tv(ctx, tv_id))


def admin_view(ctx: Any) -> dict[str, Any] | None:
    """What the admin sees: never the password."""
    details = moment_settings.wifi(ctx)
    settings = load(ctx)
    if details is None:
        return None
    return {"ssid": details["ssid"], "security": details["security"],
            "has_password": bool(details["password"]), **settings.model_dump(mode="json"),
            "on": feature_on(ctx)}
