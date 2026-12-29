"""Packages (#348): deliveries today and a package at the door (deliveries/).

  GET  /api/deliveries           any screen: what the walls, tiles and phones show
                                 now (deliveries/service.py `view`); `{"on": false}`
                                 with the feature off. Pushed too, as a `packages`
                                 directive, whenever it changes. A screen that
                                 may not see the cameras (a Guest screen) is
                                 never told which camera or its picture.
  GET  /api/deliveries/admin     the admin: the sensors found in Home Assistant,
                                 the ones set aside, the settings and the view
  PUT  /api/deliveries/settings  the admin: sensors picked by hand or set aside,
                                 and the alerts (each off until switched on),
                                 the phones too (`phones`)

Everything comes from the house's own Home Assistant (deliveries/sources.py):
Homeframe never asks for a carrier, shop or email sign-in of its own.
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from homeframe.auth.deps import caller_of, get_context, require_admin, require_viewer
from homeframe.core.context import AppContext
from homeframe.deliveries.service import MAX_PICKED, deliveries_of

router = APIRouter(prefix="/api/deliveries", tags=["packages"])


class Picked(BaseModel):
    entity_id: str = Field(min_length=3, max_length=255, pattern=r"^[a-z_]+\.[a-z0-9_]+$")
    role: Literal["coming", "delivered", "porch"]
    name: str = Field(default="", max_length=40)


class SettingsBody(BaseModel):
    picked: list[Picked] | None = Field(default=None, max_length=MAX_PICKED)
    ignored: list[str] | None = Field(default=None, max_length=100)
    alert_delivered: bool | None = None
    alert_porch: bool | None = None
    remind: bool | None = None
    remind_after_minutes: int | None = Field(default=None, ge=0, le=24 * 60)
    phones: bool | None = None


@router.get("")
async def now(
    ctx: AppContext = Depends(get_context),
    viewer: Any = Depends(require_viewer),
) -> dict[str, Any]:
    service = deliveries_of(ctx)
    if service.on() != bool(service.view().get("on")):
        # Switched on or off under Features since the last look: read now, not
        # at the next tick.
        await service.refresh()
    return {"packages": service.view_for(caller_of(viewer))}


@router.get("/admin")
async def admin_view(
    ctx: AppContext = Depends(get_context),
    _admin: Any = Depends(require_admin),
) -> dict[str, Any]:
    service = deliveries_of(ctx)
    await service.refresh()
    return service.admin_view()


@router.put("/settings")
async def put_settings(
    body: SettingsBody,
    ctx: AppContext = Depends(get_context),
    _admin: Any = Depends(require_admin),
) -> dict[str, Any]:
    service = deliveries_of(ctx)
    patch = body.model_dump(exclude_none=True)
    await service.save_settings(patch)
    return service.admin_view()
