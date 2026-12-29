"""Signature moments (moments/, docs/MOMENTS.md).

  GET  /api/moments                        admin: the settings, the doorbells found with their
                                           cameras and speakers, what is left to Home Assistant, the
                                           guests' Wi-Fi (never its password), the rooms
  PUT  /api/moments/settings               admin: change them
  POST /api/moments/doorbell/test          admin: "Try it": ring as a press would, marked a test
                                           (`silent`, one `screen`, `tvs`)
  POST /api/moments/doorbell/speaker-test  admin: "Try the speaker": one line at a door's speaker
  POST /api/moments/doorbell/take-back     admin: Homeframe rings the doorbell again
  POST /api/moments/lights/{room}/take-back
                                           admin: the morning lights may light that room again
  PUT  /api/moments/wifi                   admin: the guests' Wi-Fi (the secret store) and
                                           where it shows (moments/wifi.py)
  GET  /api/moments/wifi                   a screen that shows it: its Wi-Fi card (404 elsewhere)
  POST /api/moments/dinner                 a screen or a signed-in phone: "Dinner's ready"
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, ValidationInfo, field_validator

from homeframe.auth.deps import current_panel, get_context, require_admin, require_viewer
from homeframe.auth.users import User
from homeframe.core.context import AppContext
from homeframe.core.logging import get_logger
from homeframe.ha.entity_ids import validate_entity_ids
from homeframe.moments import house
from homeframe.moments import settings as moment_settings
from homeframe.moments import wifi as guest_wifi
from homeframe.moments.dinner import call_dinner
from homeframe.moments.doorbell import SPEAKER_TEST_WORDS, doorbell_of
from homeframe.moments.morning import morning_of
from homeframe.moments.settings import MomentSettings

router = APIRouter(prefix="/api/moments", tags=["moments"])
log = get_logger(__name__)


class WifiBody(BaseModel):
    #: Empty: forget the guests' Wi-Fi.
    ssid: str = Field(default="", max_length=32)
    #: None keeps the one kept; empty removes it (an open network).
    password: str | None = Field(default=None, max_length=63)
    security: Literal["WPA", "WEP", "nopass"] = "WPA"
    #: The admin says this is the guest network, not the one the household's
    #: own devices use (#351): asked whenever the name changes.
    guest_network: bool = False
    #: Where it shows and who sees the password in words (moments/wifi.py);
    #: None keeps what is saved.
    screens: list[str] | None = Field(default=None, max_length=guest_wifi.MAX_SCREENS)
    words: Literal["household", "everyone"] | None = None
    #: A Home Assistant entity whose state is the password; empty: none.
    source_entity: str | None = Field(default=None, max_length=255)
    #: The TVs (ids) whose Wi-Fi screen shows it; None keeps what is saved.
    tvs: list[str] | None = Field(default=None, max_length=guest_wifi.MAX_SCREENS)
    #: A network that does not announce its name (the code's `H:true`); None keeps it.
    hidden: bool | None = None


class DoorbellTestBody(BaseModel):
    #: The card without the chime.
    silent: bool = False
    #: One screen (its panel id) instead of all of them.
    screen: str | None = Field(default=None, max_length=64)
    #: The TVs show it too (they do not for a test, unless asked).
    tvs: bool = False
    #: Ring the chosen screens even in quiet hours (a test only).
    anyway: bool = False


class SpeakerTestBody(BaseModel):
    #: The speaker to try: a media player or a voice satellite, as in the form
    #: (saved or not).
    speaker: str = Field(min_length=3, max_length=255)
    #: The text-to-speech entity for a media player; empty: the first one.
    tts: str = Field(default="", max_length=255)
    #: What to say; empty: Homeframe's own test line.
    words: str = Field(default="", max_length=moment_settings.DOOR_REPLY_LENGTH)

    @field_validator("speaker", "tts")
    @classmethod
    def _entity(cls, value: str, info: ValidationInfo) -> str:
        value = value.strip()
        if not value and info.field_name == "tts":
            return value
        validate_entity_ids([value])
        domain = value.split(".", 1)[0]
        allowed = ("tts",) if info.field_name == "tts" else moment_settings.SPEAKER_DOMAINS
        if domain not in allowed:
            raise ValueError(f"{value!r} cannot be used here")
        return value

    @field_validator("words")
    @classmethod
    def _words(cls, value: str) -> str:
        return " ".join(value.split())


def _cameras(ctx: AppContext) -> dict[str, str]:
    """What a doorbell's camera can be, by the name the screens use, with the
    household's words for each: Frigate's cameras by their names, and Home
    Assistant's by their entity ids (`camera.x`, read from Home Assistant:
    ha/cameras.py), but for one that is a Frigate camera's own."""
    from homeframe.frigate.config import camera_label

    out: dict[str, str] = {}
    frigate = getattr(ctx, "frigate", None)
    words = ctx.frigate_config.camera_names() if getattr(ctx, "frigate_config", None) else {}
    try:
        for camera in frigate.cached_cameras() or []:
            if camera.enabled:
                out[camera.name] = camera_label(camera.name, words)
    except Exception as exc:  # noqa: BLE001 - no Frigate: Home Assistant's cameras alone
        log.debug("moments_frigate_cameras_unknown", error=str(exc)[:200])
    snapshot = getattr(getattr(ctx, "registry", None), "snapshot", None)
    for entity in (getattr(snapshot, "entities", None) or {}).values():
        if entity.domain == "camera" and not entity.disabled:
            if entity.entity_id.split(".", 1)[1] in out:
                continue
            out[entity.entity_id] = entity.name or camera_label(entity.entity_id.split(".", 1)[1])
    return dict(sorted(out.items(), key=lambda item: (item[1].lower(), item[0])))


def _speakers(ctx: AppContext) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """What could speak at a door (media players and voice satellites, by
    name), and Home Assistant's text-to-speech entities for a media player,
    by id: the first is the one used where none is chosen."""
    snapshot = getattr(getattr(ctx, "registry", None), "snapshot", None)
    entities = [e for e in (getattr(snapshot, "entities", None) or {}).values()
                if not e.disabled]
    found = [{"entity_id": e.entity_id, "name": e.name or e.entity_id}
             for e in entities if e.domain in moment_settings.SPEAKER_DOMAINS]
    voices = [{"entity_id": e.entity_id, "name": e.name or e.entity_id}
              for e in entities if e.domain == "tts"]
    return (sorted(found, key=lambda s: (s["name"].lower(), s["entity_id"])),
            sorted(voices, key=lambda s: s["entity_id"]))


def _tvs() -> list[dict[str, str]]:
    """Every TV by id and name; none where there is no TV store."""
    try:
        from homeframe.tv import store as tv_db

        rows = tv_db.q("select id, name from tvs")
    except Exception:  # noqa: BLE001 - no TV store: no TVs to list
        log.info("moments_tv_listing_failed")
        return []
    return [{"id": r["id"], "name": r["name"] or r["id"]}
            for r in sorted(rows, key=lambda r: (str(r["name"] or "").lower(), r["id"]))]


def _overview(ctx: AppContext) -> dict[str, Any]:
    settings = moment_settings.load(ctx)
    rooms = {room.id: room.name for room in ctx.panels.list_rooms()}
    speakers, voices = _speakers(ctx)
    left = moment_settings.lights_left_to_house(ctx)
    cameras = _cameras(ctx)
    return {
        "settings": settings.model_dump(mode="json"),
        "doorbells": doorbell_of(ctx).status(),
        # The house's own automation rings its doorbell: left to it (docs/MOMENTS.md).
        "doorbell_left_to_house": moment_settings.house_rings_doorbell(ctx) is not None,
        "lights_left_to_house": [{"room": room, "name": rooms.get(room, room)}
                                 for room in sorted(left)],
        # Rooms the morning lit and still tends (moments/morning.py `tending`).
        "lights_tending": [{**v, "name": rooms.get(v["room"], v["room"])}
                           for v in morning_of(ctx).tending()],
        # Never the password (moments/wifi.py `admin_view`).
        "wifi": guest_wifi.admin_view(ctx),
        "screens": [{"id": p.id, "name": p.name} for p in
                    sorted(ctx.panels.list(), key=lambda p: (p.name or "").lower())],
        # The TVs, for the Wi-Fi's "Where it shows" (Homeframe for TV's Wi-Fi screen).
        "tvs": _tvs(),
        "rooms": [{"id": i, "name": n} for i, n in sorted(rooms.items(), key=lambda p: p[1])],
        "kitchen": house.kitchen(ctx, settings.kitchen_room),
        # The values the screens use, and each one's name for people.
        "cameras": list(cameras),
        "camera_names": cameras,
        # For "Speaker at the door" (#211): what could speak there, and whether
        # a media player among them could be spoken to (`tts.speak`).
        "speakers": speakers,
        "tts": bool(voices),
        # For "Voice" (#261): which of them speaks at a door; the first unless chosen.
        "tts_entities": voices,
    }


@router.get("")
def overview(
    ctx: AppContext = Depends(get_context), _admin: User = Depends(require_admin)
) -> dict[str, Any]:
    return _overview(ctx)


@router.put("/settings")
async def save_settings(
    body: MomentSettings,
    request: Request,
    ctx: AppContext = Depends(get_context),
    admin: User = Depends(require_admin),
) -> dict[str, Any]:
    moment_settings.save(ctx, body)
    await doorbell_of(ctx).refresh()
    ctx.audit.record(actor=admin.id, action="moments.settings", target=None,
                     detail={"doorbell": body.doorbell, "dinner": body.dinner,
                             "guest_lights": body.guest_lights,
                             "morning_lights": body.morning_lights},
                     request=request, outcome="ok")
    return _overview(ctx)


@router.post("/doorbell/test")
async def test_doorbell(
    request: Request,
    body: DoorbellTestBody | None = None,
    ctx: AppContext = Depends(get_context),
    admin: User = Depends(require_admin),
) -> dict[str, Any]:
    """"Try it": the doorbell's ring on the screens (and signed-in phones), as a
    press would, marked "Test ring". `rang` is how many were rung: 0 when every
    screen is asleep, busy or has no page open; `skipped` says which and why
    (quiet, busy, no_page, access). `anyway` rings through quiet hours. Never a
    missed call. `tvs`: the TVs told, by name (asked for with `tvs`).

    Async on purpose: the TVs are told in a task on the server's loop, and a
    synchronous route runs in a worker thread with no loop, so a test with
    `tvs` reached none of them (#299)."""
    body = body or DoorbellTestBody()
    if body.screen is not None and not any(p.id == body.screen for p in ctx.panels.list()):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such screen")
    result = doorbell_of(ctx).test_ring(silent=body.silent, screen=body.screen, tvs=body.tvs,
                                          anyway=body.anyway)
    ctx.audit.record(actor=admin.id, action="moments.doorbell.test", target=body.screen,
                     detail={"silent": body.silent, "anyway": body.anyway,
                             "rang": result["rang"]}, request=request)
    return result


@router.post("/doorbell/speaker-test")
async def test_doorbell_speaker(
    body: SpeakerTestBody,
    request: Request,
    ctx: AppContext = Depends(get_context),
    admin: User = Depends(require_admin),
) -> dict[str, Any]:
    """"Try the speaker": say one short line at a door's speaker, the way a
    quick reply is said (`assist_satellite.announce`, or `tts.speak` for a
    media player). No ring, no card, no TV. `ok`, and when not, `code`:
    `no_tts` (a media player, and Home Assistant has no text-to-speech) or
    `failed`."""
    words = body.words or SPEAKER_TEST_WORDS
    why = await doorbell_of(ctx).try_speaker(body.speaker, body.tts, words)
    ctx.audit.record(actor=admin.id, action="moments.doorbell.speaker_test", target=body.speaker,
                     detail={"code": why}, request=request,
                     outcome="ok" if why is None else "failed")
    return {"ok": why is None, "code": why, "said": words}


@router.post("/doorbell/take-back")
def take_doorbell_back(
    request: Request, ctx: AppContext = Depends(get_context), admin: User = Depends(require_admin)
) -> dict[str, Any]:
    """Homeframe rings the doorbell again, where it had left it to the house's own
    automation (remove that automation first, or both will ring)."""
    moment_settings.note_house_rings_doorbell(ctx, None)
    ctx.audit.record(actor=admin.id, action="moments.doorbell.take_back", request=request)
    return _overview(ctx)


@router.post("/lights/{room}/take-back")
def take_lights_back(
    room: str, request: Request, ctx: AppContext = Depends(get_context),
    admin: User = Depends(require_admin),
) -> dict[str, Any]:
    moment_settings.note_lights_left_to_house(ctx, room[:64], None)
    ctx.audit.record(actor=admin.id, action="moments.lights.take_back", target=room[:64],
                     request=request)
    return _overview(ctx)


def _wifi_screens(ctx: AppContext) -> dict[str, Any]:
    """Each screen's Wi-Fi card as hello says it (moments/wifi.py)."""
    return {p.id: guest_wifi.view_for_screen(ctx, p.id) for p in ctx.panels.list()}


def _wifi_tvs(ctx: AppContext) -> dict[str, Any]:
    """Each TV's Wi-Fi screen as its config says it (tv/tv_api.py `bundle_for`)."""
    return {t["id"]: guest_wifi.view_for_tv(ctx, t["id"]) for t in _tvs()}


async def _tell_tvs() -> None:
    """A TV gains or loses its Wi-Fi button at once."""
    try:
        from homeframe.tv import tvs

        await tvs.push_all()
    except Exception:  # noqa: BLE001 - a TV reads it on its next connect
        log.exception("guest_wifi_tv_push_failed")


@router.put("/wifi")
def save_wifi(
    body: WifiBody, request: Request, background: BackgroundTasks,
    ctx: AppContext = Depends(get_context),
    admin: User = Depends(require_admin),
) -> dict[str, Any]:
    from homeframe.features.gates import switch_on_use

    ssid = body.ssid.strip()
    if body.security == "WPA" and body.password is not None and 0 < len(body.password) < 8:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "A WPA password is at least 8 characters.")
    kept = moment_settings.wifi(ctx)
    if ssid and (kept is None or kept["ssid"] != ssid) and not body.guest_network:
        # Never the main network (#351): the household's own Wi-Fi on a wall
        # is every device in the house handed to whoever reads it.
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Tick that this is your guest network, not the one your own devices use.")
    current = guest_wifi.load(ctx)
    try:
        wanted = guest_wifi.WifiSettings(
            screens=current.screens if body.screens is None else body.screens,
            words=body.words or current.words,
            source_entity=(current.source_entity if body.source_entity is None
                           else body.source_entity),
            tvs=current.tvs if body.tvs is None else body.tvs,
            hidden=current.hidden if body.hidden is None else body.hidden,
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "That screen or entity cannot be used here.") from exc
    will_have = body.password if body.password is not None else (kept or {}).get("password", "")
    if ssid and body.security != "nopass" and not wanted.source_entity and not will_have:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "Type the password, or pick where Home Assistant keeps it.")
    before, tvs_before = _wifi_screens(ctx), _wifi_tvs(ctx)
    moment_settings.set_wifi(ctx, ssid, body.password, body.security)
    guest_wifi.save(ctx, wanted if ssid else guest_wifi.WifiSettings())
    # Saving a network is turning the feature on; forgetting it, off (#351).
    switch_on_use(ctx, guest_wifi.FEATURE, bool(ssid))
    if _wifi_screens(ctx) != before:
        # A screen gains or loses its menu entry and tile (hello's `wifi`).
        ctx.directives.reload_all()
    if _wifi_tvs(ctx) != tvs_before:
        background.add_task(_tell_tvs)
    # The name only: the password never reaches the audit trail.
    ctx.audit.record(actor=admin.id, action="moments.wifi", target=ssid or None, request=request)
    return _overview(ctx)


@router.get("/wifi")
async def wifi_here(
    ctx: AppContext = Depends(get_context),
    _viewer: Any = Depends(require_viewer),
    panel: Any = Depends(current_panel),
) -> dict[str, Any]:
    """The Wi-Fi card of a screen that shows it (moments/wifi.py): the name,
    the text its code carries, and the password where this screen shows it in
    words. Any other screen, or nothing set, is a 404."""
    found = await guest_wifi.card_for_screen(ctx, panel.id if panel is not None else None)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No Wi-Fi card here")
    return {"wifi": found}


@router.post("/dinner")
async def dinner(
    ctx: AppContext = Depends(get_context),
    viewer=Depends(require_viewer),
    panel=Depends(current_panel),
) -> dict[str, Any]:
    """"Dinner's ready" from this screen (its menu) or this phone: `said` is
    what the screen shows ("Told Sam and Jamie.")."""
    person = None
    if panel is None:
        person = getattr(viewer, "person_entity_id", None) or None
    return call_dinner(ctx, panel=panel, person=person).wire()
