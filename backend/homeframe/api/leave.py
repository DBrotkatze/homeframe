"""Leave-by for calendar events (leave/, #349).

  GET /api/leave/here   a wall or the tablet: the leave-bys of the people it
                        may show (its viewer, the people in its room, those
                        who share their brief everywhere); a phone: its own
                        person's. `{"leave": [...]}`, soonest first; [] with
                        the feature off or nothing near.

A screen never names whose it wants: the server decides, as for the morning
brief (api/brief.py), so a wall cannot ask for someone's day from a room
they are not in. The leave-bys are worked out on the server's own clock
(leave/service.py), so asking is cheap and starts no lookup.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from homeframe.auth.deps import current_panel, current_user, get_context, require_viewer
from homeframe.core.context import AppContext
from homeframe.leave.service import leave_of

router = APIRouter(prefix="/api/leave", tags=["leave"])


@router.get("/here")
async def leave_here(
    ctx: AppContext = Depends(get_context),
    _viewer: Any = Depends(require_viewer),
    panel: Any = Depends(current_panel),
    user: Any = Depends(current_user),
) -> dict[str, Any]:
    service = leave_of(ctx)
    if panel is not None:
        people = service.people_for_panel(panel)
    elif user is not None:
        people = service.people_for_user(user)
    else:
        people = []
    return {"leave": service.for_people(people)}
