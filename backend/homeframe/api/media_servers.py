"""Jellyfin and Emby (#354): the connections, set up under Settings → Connections.

    GET    /api/media-servers                 both servers' connections (admin)
    PUT    /api/media-servers/{kind}          connect: saved only once the server
                                              answers with its name and a user
    DELETE /api/media-servers/{kind}          disconnect
    POST   /api/media-servers/{kind}/refresh  read its rows (and the seasons) now

`kind` is `jellyfin` or `emby`. The API key goes to the secret store and is
never returned: the admin is told `has_key`. The TVs read the rows, artwork
and search through their own listener (tv/tv_api.py `/api/tv/library`).
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Path, status
from pydantic import BaseModel, Field

from homeframe.auth.deps import get_context, require_admin
from homeframe.auth.users import User
from homeframe.core.context import AppContext
from homeframe.core.logging import get_logger
from homeframe.mediaserver.client import MediaServerClient, MediaServerError, said
from homeframe.mediaserver.config import AddressError, clean_address
from homeframe.mediaserver.flavors import FLAVORS, KINDS
from homeframe.mediaserver.service import MediaServers, media_servers_of

log = get_logger(__name__)

router = APIRouter(prefix="/api/media-servers", tags=["media_servers"])

KIND = Path(pattern="^(jellyfin|emby)$")


class MediaServerIn(BaseModel):
    base_url: str = Field(min_length=1, max_length=512)
    # Omitted: keep the stored key.
    api_key: str | None = Field(default=None, max_length=256)
    # Whose rows (Continue watching, Favorites): empty for the first administrator.
    user: str = Field(default="", max_length=128)


def _view(service: MediaServers) -> dict[str, Any]:
    return {"servers": [service.public(kind) for kind in KINDS]}


async def _after_change(ctx: AppContext) -> None:
    """The TVs get their rows (or lose them) now, and the seasons read the
    library again if it is now this server's."""
    from homeframe.tv import tvs

    try:
        if ctx.seasons.source() not in ("", "plex"):
            await ctx.seasons.refresh()
        await ctx.seasons.changed(tvs.push_all)
    except Exception:  # noqa: BLE001 - saved; a TV reads it when it reconnects
        log.exception("media_server_push_failed")


@router.get("")
def read_servers(
    ctx: AppContext = Depends(get_context),
    _user: User = Depends(require_admin),
) -> dict[str, Any]:
    return _view(media_servers_of(ctx))


@router.put("/{kind}")
async def write_server(
    body: MediaServerIn,
    kind: str = KIND,
    ctx: AppContext = Depends(get_context),
    _user: User = Depends(require_admin),
) -> dict[str, Any]:
    """Saved only once the server answers with its name and the user is found:
    a wrong address or key never replaces one that works."""
    service = media_servers_of(ctx)
    flavor = FLAVORS[kind]
    try:
        base_url = clean_address(body.base_url, kind)
    except AddressError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    api_key = (body.api_key or "").strip() or service.config.api_key(kind)
    if not api_key:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            f"{flavor.name} needs an API key")
    trial = MediaServerClient(
        flavor, lambda: base_url, lambda: api_key, lambda: body.user,
        transport=getattr(service.clients[kind], "_transport", None),
    )
    try:
        server = await trial.identity()
        await trial.user_id()
    except MediaServerError as exc:
        log.info("media_server_link_failed", server=kind, code=exc.code, error=str(exc))
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, said(exc.code, flavor.name)) from exc
    before = (service.config.base_url(kind), service.config.server(kind).get("id"),
              service.config.user(kind))
    service.config.save(kind, base_url, api_key=api_key, user=body.user, server=server)
    if before != (base_url, server["id"], body.user.strip()):
        service.forget(kind)
    await service.refresh(kind)
    await _after_change(ctx)
    log.info("media_server_connected", server=kind)
    return {**_view(service), "connected": service.public(kind)}


@router.delete("/{kind}")
async def clear_server(
    kind: str = KIND,
    ctx: AppContext = Depends(get_context),
    _user: User = Depends(require_admin),
) -> dict[str, Any]:
    service = media_servers_of(ctx)
    service.config.clear(kind)
    service.forget(kind)
    await _after_change(ctx)
    log.info("media_server_disconnected", server=kind)
    return _view(service)


@router.post("/{kind}/refresh")
async def refresh_server(
    kind: str = KIND,
    ctx: AppContext = Depends(get_context),
    _user: User = Depends(require_admin),
) -> dict[str, Any]:
    service = media_servers_of(ctx)
    if not service.config.configured(kind):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Connect {FLAVORS[kind].name} first")
    ok = await service.refresh(kind)
    await _after_change(ctx)
    return {**_view(service), "ok": ok}
