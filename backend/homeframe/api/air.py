"""Air quality, pollen and UV (air/, #350).

GET /api/air/now   any screen: `{"air": [notice, ...]}`, the lines worth
                   saying now (air/levels.py `notices`); [] with the feature
                   off or the air, pollen and UV all fine
GET /api/air       the admin: the settings, every sensor found with its
                   reading, and the lines now
PUT /api/air       the admin: the settings (a whole `AirSettings`), and `on`
                   to switch the feature on or off from its own page
                   (features/gates.py `switch_on_use`), then as GET
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request

from homeframe.air import settings as air_settings
from homeframe.air.service import FEATURE, air_of
from homeframe.auth.deps import get_context, require_admin, require_viewer
from homeframe.auth.users import User
from homeframe.core.context import AppContext

router = APIRouter(prefix="/api/air", tags=["air"])


class AirBody(air_settings.AirSettings):
    #: Show the air on the screens: the feature's switch, from its own page.
    on: bool | None = None


@router.get("/now")
async def air_now(
    ctx: AppContext = Depends(get_context),
    _viewer: Any = Depends(require_viewer),
) -> dict[str, Any]:
    return {"air": await air_of(ctx).now()}


@router.get("")
async def air_overview(
    ctx: AppContext = Depends(get_context),
    _admin: User = Depends(require_admin),
) -> dict[str, Any]:
    service = air_of(ctx)
    await service.refresh()
    return service.overview()


@router.put("")
async def save_air(
    body: AirBody,
    request: Request,
    ctx: AppContext = Depends(get_context),
    admin: User = Depends(require_admin),
) -> dict[str, Any]:
    from homeframe.features.gates import switch_on_use

    air_settings.save(ctx, air_settings.AirSettings.model_validate(body.model_dump(exclude={"on"})))
    if body.on is not None:
        switch_on_use(ctx, FEATURE, body.on)
    service = air_of(ctx)
    await service.refresh()
    await service.tick()
    ctx.audit.record(
        actor=admin.id,
        action="air.settings",
        target=None,
        detail={"on": body.on, "alert": body.alert, "sensors": len(body.sensors)},
        request=request,
        outcome="ok",
    )
    return service.overview()
