"""Screen time (#344): the admin's side of the allowance ledger (allowance/).

Everything here is admin-only: each person's daily minutes of a kind and
"chores first", the heads-up before the end, a correction to today, and the
TV's own rules (tv/kid_time.py): the TVs that ask "Who's watching?" and each
kid's blocked and free apps. Spending happens elsewhere: a reward that grants
minutes is redeemed on the chores chart (api/chores.py), and a grown-up adds
time with their PIN on the TV itself.
"""

from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from homeframe.allowance.model import KIND_PATTERN, KINDS, MAX_DAY_MINUTES, Allowance
from homeframe.allowance.service import AllowanceError, allowance_of
from homeframe.auth.deps import get_context, require_admin
from homeframe.auth.users import User
from homeframe.chores.household import household
from homeframe.consoles.model import ConsoleSetup
from homeframe.consoles.service import console_time_of
from homeframe.core.context import AppContext
from homeframe.internet import routers
from homeframe.internet.model import FEATURE as INTERNET_FEATURE
from homeframe.internet.model import InternetSetup
from homeframe.internet.service import internet_time_of
from homeframe.tv import kid_time
from homeframe.tv.kid_time import TvTimeSetup

router = APIRouter(prefix="/api/allowance", tags=["allowance"])


def _tv_time(ctx: AppContext) -> kid_time.KidTime:
    found = kid_time.service()
    if found is None:
        # The TV side is not running (a bare app): its record still reads and saves.
        found = kid_time.KidTime(ctx)
    return found


def _known(ctx: AppContext, person: str) -> None:
    if person not in {m.id for m in household(ctx)}:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            f"No such person: {person}. Add them under People first.")


@router.get("")
def get_allowance(ctx: AppContext = Depends(get_context),
                  _admin: User = Depends(require_admin)) -> dict:
    ledger = allowance_of(ctx)
    setup = ledger.setup()
    people = household(ctx)
    return {
        **setup.model_dump(mode="json"),
        "kinds": list(KINDS),
        "people": [m.public() for m in people],
        # Each allowance's day as it stands, by person and kind.
        "today": {m.id: ledger.summary(m.id) for m in people
                  if any(a.person == m.id for a in setup.allowances)},
        "tv": {**_tv_time(ctx).setup().model_dump(mode="json"),
               # The kids who need their PIN to be picked on a TV (never the PINs).
               "pins": sorted(_tv_time(ctx).kid_pins())},
        # The consoles counted against console minutes (#341, consoles/), each
        # with whether it is on and who is playing it now.
        "consoles": _consoles(ctx),
        # The devices paused at the router for internet time (#345, internet/).
        "internet": _internet(ctx),
    }


def _internet(ctx: AppContext) -> dict:
    from homeframe.features.gates import feature_on

    service = internet_time_of(ctx)
    return {**service.setup().model_dump(mode="json"), "now": service.chart(),
            "on": feature_on(ctx, INTERNET_FEATURE)}


def _consoles(ctx: AppContext) -> dict:
    service = console_time_of(ctx)
    return {**service.setup().model_dump(mode="json"), "now": service.chart()}


@router.put("/rules/{person}/{kind}")
def put_rule(person: str, kind: str, body: Allowance, request: Request,
             ctx: AppContext = Depends(get_context),
             admin: User = Depends(require_admin)) -> dict:
    if (body.person, body.kind) != (person, kind):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "The person or kind in the address and the body differ")
    _known(ctx, person)
    saved = allowance_of(ctx).save_rule(body)
    ctx.audit.record(actor=admin.id, action="allowance.set", target=f"{person}/{kind}",
                     detail=body.model_dump(mode="json"), request=request)
    return saved.model_dump(mode="json")


@router.delete("/rules/{person}/{kind}")
def delete_rule(person: str, kind: str, request: Request,
                ctx: AppContext = Depends(get_context),
                admin: User = Depends(require_admin)) -> dict:
    if not allowance_of(ctx).remove_rule(person, kind):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    ctx.audit.record(actor=admin.id, action="allowance.remove", target=f"{person}/{kind}",
                     request=request)
    return {"deleted": f"{person}/{kind}"}


class OptionsBody(BaseModel):
    warn_minutes: int = Field(ge=1, le=30)


@router.put("/options")
def put_options(body: OptionsBody, ctx: AppContext = Depends(get_context),
                _admin: User = Depends(require_admin)) -> dict:
    return {"warn_minutes": allowance_of(ctx).save_options(warn_minutes=body.warn_minutes)
            .warn_minutes}


class AdjustBody(BaseModel):
    # More (or, below zero, fewer) minutes today.
    minutes: int = Field(ge=-MAX_DAY_MINUTES, le=MAX_DAY_MINUTES)
    note: str = Field(default="", max_length=80)


@router.post("/rules/{person}/{kind}/adjust")
def adjust(person: str, kind: str, body: AdjustBody, request: Request,
           ctx: AppContext = Depends(get_context),
           admin: User = Depends(require_admin)) -> dict:
    """More time today, or less, from the admin: an entry with its note."""
    if not re.fullmatch(KIND_PATTERN, kind):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "No such kind")
    _known(ctx, person)
    try:
        state = allowance_of(ctx).grant(person, kind, body.minutes, source="adjust",
                                        by=f"user:{admin.id}", approved_by=admin.id,
                                        label=body.note)
    except AllowanceError as error:
        raise HTTPException(error.status, detail={"error": error.message,
                                                  "code": error.code}) from error
    ctx.audit.record(actor=admin.id, action="allowance.adjust", target=f"{person}/{kind}",
                     detail={"minutes": body.minutes}, request=request)
    return state


@router.get("/ledger")
def ledger(person: str | None = None, kind: str | None = None, limit: int = 100,
           ctx: AppContext = Depends(get_context),
           _admin: User = Depends(require_admin)) -> list[dict]:
    return allowance_of(ctx).ledger(person=person, kind=kind, limit=max(1, min(limit, 500)))


@router.put("/tv")
def put_tv(setup: TvTimeSetup, request: Request, ctx: AppContext = Depends(get_context),
           admin: User = Depends(require_admin)) -> dict:
    """The TVs that ask "Who's watching?" and each kid's blocked and free apps."""
    for person in setup.apps:
        _known(ctx, person)
    saved = _tv_time(ctx).save(setup)
    ctx.audit.record(actor=admin.id, action="allowance.tv", target="tv",
                     detail={"tvs": saved.tvs}, request=request)
    return saved.model_dump(mode="json")


class KidPinBody(BaseModel):
    # Digits are checked by the service, so a refusal never echoes the PIN back.
    pin: str = Field(min_length=4, max_length=12)


@router.put("/tv/pins/{person}")
def put_kid_pin(person: str, body: KidPinBody, request: Request,
                ctx: AppContext = Depends(get_context),
                admin: User = Depends(require_admin)) -> dict:
    """A kid's PIN for the TV's "Who's watching?" (#364): with one, picking
    their face takes it (or a grown-up's), so a sibling can't pick them.
    Hashed; never written down or sent back."""
    if not any(m.id == person and m.kid for m in household(ctx)):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "A picker PIN is for a kid. Mark them as a kid under People first.")
    try:
        _tv_time(ctx).set_kid_pin(person, body.pin)
    except kid_time.KidTimeError as error:
        raise HTTPException(status.HTTP_409_CONFLICT if error.code == "pin_taken"
                            else status.HTTP_422_UNPROCESSABLE_CONTENT,
                            detail={"error": str(error), "code": error.code}) from error
    ctx.audit.record(actor=admin.id, action="allowance.tv_pin", target=person, request=request)
    return {"person": person, "pin": True}


@router.delete("/tv/pins/{person}")
def delete_kid_pin(person: str, request: Request, ctx: AppContext = Depends(get_context),
                   admin: User = Depends(require_admin)) -> dict:
    _tv_time(ctx).set_kid_pin(person, None)
    ctx.audit.record(actor=admin.id, action="allowance.tv_pin_remove", target=person,
                     request=request)
    return {"person": person, "pin": False}


@router.put("/consoles")
async def put_consoles(setup: ConsoleSetup, request: Request,
                       ctx: AppContext = Depends(get_context),
                       admin: User = Depends(require_admin)) -> dict:
    """The consoles (#341): what says each is on, its room and default player,
    and what happens when the time is up. Async: the console service is the
    event loop's (consoles/service.py)."""
    for console in setup.consoles:
        if console.player:
            _known(ctx, console.player)
    saved = console_time_of(ctx).save(setup)
    ctx.audit.record(actor=admin.id, action="allowance.consoles", target="consoles",
                     detail={"consoles": [c.model_dump(mode="json") for c in saved.consoles]},
                     request=request)
    return _consoles(ctx)


@router.put("/internet")
async def put_internet(setup: InternetSetup, request: Request,
                       ctx: AppContext = Depends(get_context),
                       admin: User = Depends(require_admin)) -> dict:
    """The devices for internet time (#345): whose each is, what says it is
    online, and how the router blocks it. Saving them does not switch the
    feature on. Async: the internet service is the event loop's
    (internet/service.py)."""
    for device in setup.devices:
        _known(ctx, device.person)
    saved = internet_time_of(ctx).save(setup)
    ctx.audit.record(actor=admin.id, action="allowance.internet", target="internet",
                     detail={"devices": [d.model_dump(mode="json") for d in saved.devices]},
                     request=request)
    return _internet(ctx)


@router.get("/internet/found")
def internet_found(ctx: AppContext = Depends(get_context),
                   _admin: User = Depends(require_admin)) -> dict:
    """The router's own devices in Home Assistant (#345): each router device
    tracker and the switch that blocks it, when its integration has one."""
    return {"devices": routers.found(ctx)}
