"""Pausing a kid's internet by voice (#345): "pause Sam's internet", "pause
the internet for Sam for an hour", "turn Sam's internet back on".

The integration's `HomeframePauseInternet` intent lands here through
`voice/action` (`action: internet`, with `who`, `state` "pause" or
"resume", and a `duration` as said). The same rules as a grant by voice
(voice/grant.py), in this order; the first that fails answers and does
nothing:

1. Internet time is switched on (`internet_time`).
2. A request held to a Kid or Guest profile is refused: the scoped voice never
   pauses or resumes anybody's internet (permissions/voice.py `NEVER_INTENTS`).
3. The speaker is recognized as a grown-up (voice/scoped.py `known_adult`).
4. The person said is a household person with devices for internet time.
5. How long, for a pause: as said, up to a day; nothing said is until resumed.

Resuming lifts the pause only: a day whose internet time is over stays over,
and the answer says so.
"""

from __future__ import annotations

from typing import Any

from homeframe.core.logging import get_logger
from homeframe.voice.action_words import Said
from homeframe.voice.grant import clock
from homeframe.voice.grant_words import VOICE_GRANT_MAX, duration, said_duration

log = get_logger(__name__)

INTENT = "HomeframePauseInternet"
#: The audit trail's action for a pause or resume by voice that was refused.
REFUSED = "voice.internet"


def _no(speech: str) -> dict[str, Any]:
    return {"handled": True, "ok": False, "speech": speech}


def _write(ctx: Any, caller: Any, why: str, text: str) -> None:
    audit = getattr(ctx, "audit", None)
    if audit is None:
        return
    try:
        audit.record(actor=caller.actor, action=REFUSED, target=None, outcome="refused",
                     detail={"via": caller.via, "why": why, "text": text},
                     request=caller.request)
    except Exception:  # noqa: BLE001 - the trail is never worth a failed answer
        log.exception("voice_internet_audit_failed")


async def internet_by_voice(ctx: Any, body: dict[str, Any], caller: Any, held: Any,
                            refuse: Any) -> dict[str, Any]:
    """Pause or resume what `body` asks for, or say why not. `held`: the Kid
    or Guest policy the request is held to (None: the house's own voice);
    `refuse`: VoiceActions._refused for it."""
    from homeframe.features.gates import feature_on
    from homeframe.internet.model import FEATURE
    from homeframe.internet.service import InternetError, internet_time_of
    from homeframe.voice.scoped import _person_record, scoped_voice_of

    if not feature_on(ctx, FEATURE):
        return _no(Said("internet.off"))
    if held is not None:
        refused = refuse(body, INTENT)
        if refused:
            return refused
    text = str(body.get("text") or "")[:160]
    speaker = scoped_voice_of(ctx).known_adult(body)
    if speaker is None:
        _write(ctx, caller, "speaker", text)
        return _no(Said("internet.notKnown"))
    said_who = " ".join(str(body.get("who") or "").split())
    person = _person_record(ctx, said_who) if said_who else None
    if person is None:
        return _no(Said("grant.whoUnknown", who=said_who) if said_who else Said("grant.whoFor"))
    name = str(getattr(person, "display_name", "") or person.id)
    service = internet_time_of(ctx)
    if not service.setup().of(person.id):
        return _no(Said("internet.noDevices", name=name))
    resume = str(body.get("state") or "pause").strip().casefold() in ("resume", "on", "unpause")
    by = f"person:{speaker.id}"
    if resume:
        try:
            row = service.resume(person.id, by=by)
        except InternetError:
            return _no(Said("internet.failed"))
        _audit(ctx, caller, speaker.id, person.id, "resume", None)
        if row.get("blocked"):
            return {"handled": True, "ok": True, "speech": Said("internet.resumedOver", name=name)}
        return {"handled": True, "ok": True, "speech": Said("internet.resumed", name=name)}
    length = None
    said = str(body.get("duration") or "").strip()
    if said:
        length = duration(said)
        if length is None:
            return _no(Said("grant.howLong"))
        if length > VOICE_GRANT_MAX:
            return _no(Said("internet.tooLong"))
    minutes = max(1, round(length.total_seconds() / 60)) if length is not None else None
    try:
        service.pause(person.id, by=by, minutes=minutes)
    except InternetError:
        return _no(Said("internet.failed"))
    _audit(ctx, caller, speaker.id, person.id, "pause", minutes)
    if length is None:
        return {"handled": True, "ok": True, "speech": Said("internet.paused", name=name)}
    from homeframe.voice.scoped import _now

    until = _now() + length
    return {"handled": True, "ok": True, "until": until.isoformat(),
            "speech": Said("internet.pausedFor", name=name, duration=said_duration(length),
                           time=clock(until))}


def _audit(ctx: Any, caller: Any, speaker: str, person: str, action: str,
           minutes: int | None) -> None:
    audit = getattr(ctx, "audit", None)
    if audit is None:
        return
    try:
        audit.record(actor=f"person:{speaker}", action=f"internet_time.{action}", target=person,
                     detail={"via": "voice", "minutes": minutes}, request=caller.request)
    except Exception:  # noqa: BLE001 - the trail is never worth a failed answer
        log.exception("voice_internet_audit_failed")
