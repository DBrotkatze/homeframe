"""The one reader of the house's Jellyfin and Emby servers (#354).

Every TV asks this, never the server: the rows are read every ROWS_EVERY
seconds (and at once after a change in the admin or a Mark watched), kept in
memory and on disk, and a TV reads them from its own listener with its device
token (tv/tv_api.py `GET /api/tv/library`). Artwork is fetched from the server
the first time a TV asks and kept on disk for a week, so a TV never holds the
API key and the server is asked once per poster.

A server that stops answering keeps the rows the TVs have; the admin is told
why (`error`).
"""

from __future__ import annotations

import asyncio
import json
import os
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from homeframe.core.logging import get_logger
from homeframe.ha.config import CONFIG_COLLECTION, HA_SCHEMA_VERSION
from homeframe.mediaserver import rows as row_of
from homeframe.mediaserver.client import (
    MediaServerClient,
    MediaServerError,
    said,
    valid_id,
)
from homeframe.mediaserver.config import MediaServerConfig
from homeframe.mediaserver.flavors import FLAVORS, KINDS, flavor

log = get_logger(__name__)

ROWS_EVERY = 600.0
TICK_SECONDS = 60.0
RECENT_SCAN = 80
SEARCH_LIMIT = 20
QUERY_MAX = 80
ACTIONS = ("watched", "unwatched")
#: What each kind of artwork is, at the size the TVs draw it: the server's
#: image type and the box.
IMAGE_KINDS: dict[str, tuple[str, int, int, int]] = {
    "poster": ("Primary", 300, 450, 90),
    "art": ("Backdrop", 1280, 720, 80),
}
IMAGE_MAX_AGE = 7 * 24 * 3600.0
KEEP_IMAGES = 600


class MediaServers:
    def __init__(
        self,
        config: MediaServerConfig,
        cache_dir: Path,
        *,
        clients: dict[str, MediaServerClient] | None = None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.config = config
        self._dir = cache_dir
        self._clock = clock
        self.clients = clients or {
            kind: MediaServerClient(
                FLAVORS[kind],
                lambda k=kind: config.base_url(k),
                lambda k=kind: config.api_key(k),
                lambda k=kind: config.user(k),
            )
            for kind in KINDS
        }
        self._rows: dict[str, dict[str, Any]] = {}
        self.read_at: dict[str, float] = {}
        self.errors: dict[str, str] = {}
        self._tried_at: dict[str, float] = {}
        self._sent: Any = None
        self._lock = asyncio.Lock()
        self._tasks: set[asyncio.Task] = set()
        self._load()

    # --- what is kept --------------------------------------------------------------

    def _rows_path(self, kind: str) -> Path:
        return self._dir / f"{kind}-rows.json"

    def _load(self) -> None:
        for kind in KINDS:
            try:
                body = json.loads(self._rows_path(kind).read_text())
            except (OSError, ValueError):
                continue
            if isinstance(body, dict) and isinstance(body.get("rows"), dict):
                self._rows[kind] = body["rows"]
                self.read_at[kind] = float(body.get("read_at") or 0)

    def _keep(self, kind: str, rows: dict[str, Any]) -> None:
        self._dir.mkdir(parents=True, exist_ok=True)
        path = self._rows_path(kind)
        partial = path.with_suffix(".part")
        partial.write_text(json.dumps({"rows": rows, "read_at": self.read_at[kind]},
                                      separators=(",", ":")))
        os.replace(partial, path)

    def forget(self, kind: str) -> None:
        """The connection changed or went: its rows and artwork are another server's."""
        self._rows.pop(kind, None)
        self.read_at.pop(kind, None)
        self.errors.pop(kind, None)
        self._tried_at.pop(kind, None)
        self._rows_path(kind).unlink(missing_ok=True)
        folder = self._dir / "images" / kind
        for path in folder.glob("*/*.jpg") if folder.exists() else []:
            path.unlink(missing_ok=True)

    # --- reading -------------------------------------------------------------------

    async def build(self, kind: str) -> dict[str, Any]:
        """The rows from the server now. Raises MediaServerError when it is away."""
        client = self.clients[kind]
        now = self._clock()
        recent = await client.recently_added(RECENT_SCAN)
        resume = await client.resume(row_of.ROW_MAX)
        up = await client.next_up(row_of.ROW_MAX)
        favorites = await client.favorites(row_of.ROW_MAX)
        return {
            "new": row_of.new(kind, recent, now),
            "continue": row_of.cards(kind, resume),
            "next_up": row_of.cards(kind, up),
            "favorites": row_of.cards(kind, favorites),
        }

    async def refresh(self, kind: str) -> bool:
        """Read one server's rows; a failure keeps the last good ones."""
        self._tried_at[kind] = self._clock()
        if not self.config.configured(kind):
            return False
        try:
            rows = await self.build(kind)
        except MediaServerError as exc:
            self.errors[kind] = exc.code
            log.warning("media_server_rows_failed", server=kind, code=exc.code, error=str(exc))
            return False
        self._rows[kind] = rows
        self.read_at[kind] = self._clock()
        self.errors.pop(kind, None)
        self._keep(kind, rows)
        log.info("media_server_rows_built", server=kind,
                 **{name: len(found) for name, found in rows.items()})
        return True

    async def tick(self, push: Callable[[], Awaitable[None]]) -> None:
        async with self._lock:
            for kind in self.config.kinds():
                if self._clock() - self._tried_at.get(kind, 0.0) >= ROWS_EVERY:
                    await self.refresh(kind)
        # The TVs' rows appear or go with a server: send them their config then.
        sent = self.config.kinds()
        if self._sent is None:
            self._sent = sent
        elif sent != self._sent:
            self._sent = sent
            await push()

    def kick(self, kind: str, push: Callable[[], Awaitable[None]] | None = None) -> None:
        """Read one server again now, in the background (after Mark watched)."""
        async def again() -> None:
            async with self._lock:
                await self.refresh(kind)
            if push is not None:
                await push()

        task = asyncio.get_running_loop().create_task(again())
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def loop(self, push: Callable[[], Awaitable[None]]) -> None:
        while True:
            try:
                await self.tick(push)
            except Exception:  # noqa: BLE001 - the next tick tries again
                log.exception("media_server_tick_failed")
            await asyncio.sleep(TICK_SECONDS)

    # --- what the admin and the TVs are told ---------------------------------------

    def public(self, kind: str) -> dict[str, Any]:
        rows = self._rows.get(kind) or {}
        return {
            **self.config.public(kind),
            "read_at": self.read_at.get(kind) or None,
            # In words for a person (client.SAID); the code is in the log.
            "error": said(self.errors[kind], FLAVORS[kind].name) if kind in self.errors else "",
            "rows": {name: len(found) for name, found in rows.items()},
        }

    def servers(self) -> list[dict[str, str]]:
        """The servers set up, as a TV's config names them: which app opens their titles."""
        return [{"kind": kind, "name": self.config.server(kind).get("name") or FLAVORS[kind].name,
                 "app": FLAVORS[kind].package} for kind in self.config.kinds()]

    def tv_view(self) -> dict[str, Any]:
        """Every server's rows for a TV: `{servers: [{kind, name, app, rows, updated}]}`."""
        return {"servers": [
            {**server, "rows": self._rows.get(server["kind"]) or {},
             "updated": self.read_at.get(server["kind"]) or None}
            for server in self.servers()
        ]}

    # --- the TVs' actions ------------------------------------------------------------

    async def search(self, query: str) -> list[dict[str, Any]]:
        """Movies and shows matching the words, from every server set up. A server
        that does not answer has no results (the others still do)."""
        words = (query or "").strip()[:QUERY_MAX]
        if not words:
            return []
        out: list[dict[str, Any]] = []
        for kind in self.config.kinds():
            try:
                found = await self.clients[kind].search(words, SEARCH_LIMIT)
            except MediaServerError as exc:
                log.info("media_server_search_failed", server=kind, code=exc.code)
                continue
            out.extend(row_of.cards(kind, found, SEARCH_LIMIT))
        return out

    async def action(self, kind: str, item_id: str, action: str,
                     push: Callable[[], Awaitable[None]] | None = None) -> None:
        """A poster's Mark watched / unwatched."""
        if action not in ACTIONS:
            raise ValueError(f"{action!r} is not a library action")
        flavor(kind)
        if not valid_id(item_id):
            raise ValueError("Which title?")
        await self.clients[kind].mark_played(item_id, watched=action == "watched")
        log.info("media_server_action", server=kind, action=action)
        self.kick(kind, push)

    async def find_playable(
        self, media_type: str, title: str, year: int | None = None
    ) -> tuple[str, dict[str, Any]] | None:
        """(server, item) for Watch on TV: the first server set up that has it."""
        for kind in self.config.kinds():
            found = await self.clients[kind].find_playable(media_type, title, year)
            if found:
                return kind, found
        return None

    # --- the seasons ------------------------------------------------------------------

    async def scan(self, kind: str, *, collections: list[str]) -> list[dict[str, Any]]:
        """Every movie and show for the seasons (seasons/service.py), with the members
        of the collections some season is named for marked, as Plex's scan does."""
        from homeframe.seasons.matching import has_word

        client = self.clients[kind]
        items: dict[str, dict[str, Any]] = {}
        for node in await client.scan():
            item = row_of.library_item(kind, node)
            if item is not None:
                items[item["rating_key"]] = item
        fetches = 0
        for box in await client.collections():
            name = str(box.get("Name") or "")
            if not name or not box.get("Id") or not has_word(name, collections):
                continue
            if fetches >= 60:
                break
            fetches += 1
            for node in await client.members(str(box["Id"])):
                item = items.get(str(node.get("Id") or ""))
                if item is not None and name not in item["collections"]:
                    item["collections"].append(name)
        log.info("seasons_library_scanned", server=kind, items=len(items), tag_fetches=fetches)
        return list(items.values())

    # --- the artwork -----------------------------------------------------------------

    async def image(self, kind: str, item_id: str, which: str) -> Path | None:
        """A title's poster or backdrop on disk, from the server the first time (or
        once a week); None when it has none, is not set up, or cannot be reached."""
        if kind not in FLAVORS or which not in IMAGE_KINDS or not valid_id(item_id):
            return None
        if not self.config.configured(kind):
            return None
        path = self._dir / "images" / kind / which / f"{item_id}.jpg"
        try:
            fresh = self._clock() - path.stat().st_mtime < IMAGE_MAX_AGE
        except OSError:
            fresh = False
        if fresh:
            os.utime(path)
            return path
        source, width, height, quality = IMAGE_KINDS[which]
        try:
            body, _type = await self.clients[kind].image(item_id, source, width, height, quality)
        except MediaServerError as exc:
            if path.exists():
                return path
            log.info("media_server_image_failed", server=kind, kind=which, code=exc.code)
            return None
        path.parent.mkdir(parents=True, exist_ok=True)
        partial = path.with_suffix(".part")
        partial.write_bytes(body)
        os.replace(partial, path)
        found = sorted(path.parent.glob("*.jpg"), key=lambda p: p.stat().st_mtime, reverse=True)
        for old in found[KEEP_IMAGES:]:
            old.unlink(missing_ok=True)
        return path


def media_servers_of(ctx: Any) -> MediaServers:
    """The one reader per context, made on first use (as tunarr/service.py's)."""
    service = getattr(ctx, "_media_servers", None)
    if service is None:
        service = MediaServers(
            MediaServerConfig(
                ctx.store.collection(CONFIG_COLLECTION, current_version=HA_SCHEMA_VERSION),
                ctx.secrets,
            ),
            ctx.settings.data_dir / "cache" / "media-servers",
        )
        ctx._media_servers = service  # noqa: SLF001
    return service
