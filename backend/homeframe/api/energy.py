"""Energy on the screens (energy/, #347).

GET /api/energy/now   any screen: what may be said now (energy/service.py
                      `snapshot`); `{"on": false}` with the feature off
GET /api/energy       the admin: the settings, what was found and from where,
                      and the lines now
PUT /api/energy       the admin: the settings (a whole `EnergySettings`), and
                      `on` to switch the feature on or off from its own page
                      (features/gates.py `switch_on_use`), then as GET
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request

from homeframe.auth.deps import get_context, require_admin, require_viewer
from homeframe.auth.users import User
from homeframe.core.context import AppContext
from homeframe.energy import settings as energy_settings
from homeframe.energy.service import FEATURE, energy_of

router = APIRouter(prefix="/api/energy", tags=["energy"])


class EnergyBody(energy_settings.EnergySettings):
    #: Show energy on the screens: the feature's switch, from its own page.
    on: bool | None = None


@router.get("/now")
async def energy_now(
    ctx: AppContext = Depends(get_context),
    _viewer: Any = Depends(require_viewer),
) -> dict[str, Any]:
    return await energy_of(ctx).now()


@router.get("")
async def energy_overview(
    ctx: AppContext = Depends(get_context),
    _admin: User = Depends(require_admin),
) -> dict[str, Any]:
    service = energy_of(ctx)
    await service.refresh(force=True)
    return service.overview()


@router.put("")
async def save_energy(
    body: EnergyBody,
    request: Request,
    ctx: AppContext = Depends(get_context),
    admin: User = Depends(require_admin),
) -> dict[str, Any]:
    from homeframe.features.gates import switch_on_use

    energy_settings.save(
        ctx, energy_settings.EnergySettings.model_validate(body.model_dump(exclude={"on"}))
    )
    if body.on is not None:
        switch_on_use(ctx, FEATURE, body.on)
    service = energy_of(ctx)
    await service.refresh(force=True)
    await service.tick()
    ctx.audit.record(
        actor=admin.id,
        action="energy.settings",
        target=None,
        detail={"on": body.on, "picked": sorted(body.entities)},
        request=request,
        outcome="ok",
    )
    return service.overview()
