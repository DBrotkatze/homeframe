"""Jellyfin's or Emby's API: the reads Homeframe needs, and Mark watched.

One class for both: what differs is the Flavor's (flavors.py). The address,
the API key and the user are read per call, so an admin change needs no
restart. An API key belongs to the server, not to a person, so what is "yours"
(Continue watching, Next up, Favorites, what is watched) is one user's: the
one the admin named, else the server's first administrator.

The key is a header that would follow a redirect to another host: the client
follows redirects only on the same host (core/redirects.py), and an error's
text never carries it.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any

import httpx

from homeframe.core.logging import get_logger
from homeframe.core.redirects import same_host_redirects
from homeframe.mediaserver.flavors import Flavor

log = get_logger(__name__)

TIMEOUT = 20.0
#: The fields the rows, the previews and the seasons read (Jellyfin leaves them
#: out unless asked; Emby too, for most).
FIELDS = "Overview,Genres,Tags,DateCreated,ProductionYear,OfficialRating,Studios,ParentId"
#: A user found by name is asked for again after this long (a rename, a new user).
USER_FRESH = 3600.0
SCAN_PAGE = 500
SCAN_MAX = 20_000
MAX_COLLECTION_FETCHES = 60


class MediaServerError(RuntimeError):
    def __init__(self, message: str, *, code: str = "error") -> None:
        super().__init__(message)
        self.code = code


#: What the admin is told for each code, the server's name filled in. The
#: error's own message (an address, a socket error) goes only to the log.
SAID = {
    "not_configured": "{name} is not set up",
    "unreachable": "Could not reach {name}. Check the address, and that {name} is running.",
    "invalid_key": "{name} refused the API key",
    "no_user": "{name} has no user by that name",
    "upstream": "{name} answered with an error",
    "bad_response": "{name} did not answer as expected",
}


def said(code: str, name: str) -> str:
    return SAID.get(code, "{name} did not answer").format(name=name)


def valid_id(item_id: str) -> bool:
    """A Jellyfin id (32 hex digits, or with dashes) or an Emby one (digits)."""
    text = str(item_id or "")
    return 0 < len(text) <= 64 and text.isascii() and all(c.isalnum() or c == "-" for c in text)


class MediaServerClient:
    def __init__(
        self,
        flavor: Flavor,
        base_url: Callable[[], str],
        api_key: Callable[[], str],
        user: Callable[[], str] = lambda: "",
        *,
        timeout: float = TIMEOUT,
        transport: httpx.AsyncBaseTransport | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.flavor = flavor
        self._base_url = base_url
        self._api_key = api_key
        self._user = user
        self._timeout = timeout
        self._transport = transport
        self._clock = clock
        self._user_id: tuple[tuple[str, str], str, float] | None = None

    @property
    def configured(self) -> bool:
        return bool((self._base_url() or "").strip() and self._api_key())

    def _client(self) -> httpx.AsyncClient:
        base = (self._base_url() or "").strip()
        key = self._api_key() or ""
        if not base or not key:
            raise MediaServerError(f"{self.flavor.name} is not set up", code="not_configured")
        return httpx.AsyncClient(
            base_url=self.flavor.api_base(base),
            timeout=self._timeout,
            follow_redirects=True,
            event_hooks=same_host_redirects(),
            transport=self._transport,
            headers=self.flavor.headers(key),
        )

    async def _send(self, method: str, path: str, params: dict[str, Any] | None = None
                    ) -> httpx.Response:
        name = self.flavor.name
        async with self._client() as client:
            try:
                response = await client.request(method, path, params=params or None)
            except httpx.HTTPError as exc:
                raise MediaServerError(f"Could not reach {name}: {type(exc).__name__}",
                                       code="unreachable") from exc
        if response.status_code in (401, 403):
            raise MediaServerError(f"{name} refused the API key", code="invalid_key")
        if response.status_code >= 400:
            raise MediaServerError(f"{name} answered {response.status_code}", code="upstream")
        return response

    async def get(self, path: str, **params: Any) -> Any:
        response = await self._send("GET", path, params)
        try:
            return response.json()
        except ValueError as exc:
            raise MediaServerError(f"{self.flavor.name} did not answer in JSON",
                                   code="bad_response") from exc

    @staticmethod
    def _items(body: Any) -> list[dict[str, Any]]:
        found = body.get("Items") if isinstance(body, dict) else body
        return [i for i in found or [] if isinstance(i, dict)] if isinstance(found, list) else []

    # --- who -------------------------------------------------------------------------

    async def identity(self) -> dict[str, str]:
        """The server's name, version and id: the proof the address and key work."""
        info = await self.get("/System/Info")
        if not isinstance(info, dict) or not info.get("Id"):
            raise MediaServerError(f"That address answered, but not as {self.flavor.name}",
                                   code="bad_response")
        return {"name": str(info.get("ServerName") or ""),
                "version": str(info.get("Version") or ""),
                "id": str(info.get("Id") or "")}

    async def users(self) -> list[dict[str, Any]]:
        """The server's users that can sign in: [{id, name, admin}]."""
        found = await self.get("/Users")
        out = []
        for user in found if isinstance(found, list) else []:
            if not isinstance(user, dict) or not user.get("Id"):
                continue
            policy = user.get("Policy") if isinstance(user.get("Policy"), dict) else {}
            if policy.get("IsDisabled"):
                continue
            out.append({"id": str(user["Id"]), "name": str(user.get("Name") or ""),
                        "admin": bool(policy.get("IsAdministrator"))})
        return out

    async def user_id(self) -> str:
        """The id of the user whose rows these are: the one named, else the first
        administrator, else the first user."""
        wanted = (self._user() or "").strip()
        key = ((self._base_url() or "").strip(), wanted.casefold())
        if self._user_id is not None and self._user_id[0] == key \
                and self._clock() - self._user_id[2] < USER_FRESH:
            return self._user_id[1]
        users = await self.users()
        if wanted:
            found = next((u for u in users if u["name"].casefold() == wanted.casefold()), None)
            if found is None:
                raise MediaServerError(f"{self.flavor.name} has no such user", code="no_user")
        else:
            found = next((u for u in users if u["admin"]), users[0] if users else None)
            if found is None:
                raise MediaServerError(f"{self.flavor.name} has no users", code="no_user")
        self._user_id = (key, found["id"], self._clock())
        return found["id"]

    # --- the user's library ------------------------------------------------------------

    async def query(self, **params: Any) -> list[dict[str, Any]]:
        """Items of the user's library (`Recursive`, `IncludeItemTypes`, `Filters`...)."""
        user = await self.user_id()
        path, mine = self.flavor.items(user)
        return self._items(await self.get(path, **mine, Fields=FIELDS, **params))

    async def resume(self, limit: int) -> list[dict[str, Any]]:
        user = await self.user_id()
        path, mine = self.flavor.resume(user)
        return self._items(await self.get(path, **mine, Limit=limit, MediaTypes="Video",
                                          Fields=FIELDS))

    async def next_up(self, limit: int, series_id: str = "") -> list[dict[str, Any]]:
        user = await self.user_id()
        params: dict[str, Any] = {"UserId": user, "Limit": limit, "Fields": FIELDS}
        if series_id:
            params["SeriesId"] = series_id
        return self._items(await self.get("/Shows/NextUp", **params))

    async def episodes(self, series_id: str) -> list[dict[str, Any]]:
        user = await self.user_id()
        return self._items(await self.get(f"/Shows/{series_id}/Episodes", UserId=user,
                                          Fields=FIELDS))

    async def recently_added(self, limit: int) -> list[dict[str, Any]]:
        """Unwatched movies and episodes, newest first."""
        return await self.query(Recursive="true", IncludeItemTypes="Movie,Episode",
                                Filters="IsUnplayed", SortBy="DateCreated",
                                SortOrder="Descending", Limit=limit)

    async def favorites(self, limit: int) -> list[dict[str, Any]]:
        return await self.query(Recursive="true", IncludeItemTypes="Movie,Series",
                                Filters="IsFavorite", SortBy="DateCreated",
                                SortOrder="Descending", Limit=limit)

    async def search(self, words: str, limit: int, kinds: str = "Movie,Series"
                     ) -> list[dict[str, Any]]:
        return await self.query(Recursive="true", IncludeItemTypes=kinds,
                                SearchTerm=" ".join(words.split()), Limit=limit)

    async def find_playable(
        self, media_type: str, title: str, year: int | None = None
    ) -> dict[str, Any] | None:
        """What "Watch on <room>" should start: a movie by its title (and year), or a
        show's next episode (Next up, else the first unwatched, else the first).
        `{rating_key, title}`, the shape Plex's finder answers; None when the
        library has no such title."""
        kind = "Movie" if media_type == "movie" else "Series"
        wanted = " ".join(title.casefold().split())
        found = [
            i for i in await self.search(title, 20, kind)
            if i.get("Type") == kind and i.get("Id")
            and " ".join(str(i.get("Name") or "").casefold().split()) == wanted
        ]
        if year:
            found.sort(key=lambda i: i.get("ProductionYear") != year)
        if not found:
            return None
        best = found[0]
        if kind == "Movie":
            return {"rating_key": str(best["Id"]), "title": str(best.get("Name") or title)}
        series = str(best["Id"])
        up = await self.next_up(1, series)
        if up:
            return {"rating_key": str(up[0]["Id"]), "title": str(up[0].get("Name") or title)}
        episodes = [e for e in await self.episodes(series) if e.get("Id")]
        if not episodes:
            return None
        unwatched = [e for e in episodes if not (e.get("UserData") or {}).get("Played")]
        pick = (unwatched or episodes)[0]
        return {"rating_key": str(pick["Id"]), "title": str(pick.get("Name") or title)}

    async def scan(self) -> list[dict[str, Any]]:
        """Every movie and show, a page at a time (the seasons read it once a day)."""
        out: list[dict[str, Any]] = []
        start = 0
        while start < SCAN_MAX:
            page = await self.query(Recursive="true", IncludeItemTypes="Movie,Series",
                                    StartIndex=start, Limit=SCAN_PAGE, SortBy="SortName")
            out.extend(page)
            if len(page) < SCAN_PAGE:
                break
            start += SCAN_PAGE
        return out

    async def collections(self) -> list[dict[str, Any]]:
        """The library's collections (box sets): [{Id, Name}]."""
        return await self.query(Recursive="true", IncludeItemTypes="BoxSet")

    async def members(self, collection_id: str) -> list[dict[str, Any]]:
        return await self.query(ParentId=collection_id)

    # --- writes ------------------------------------------------------------------------

    async def mark_played(self, item_id: str, *, watched: bool) -> None:
        if not valid_id(item_id):
            raise ValueError("Which title?")
        user = await self.user_id()
        path, mine = self.flavor.played(user, item_id)
        await self._send("POST" if watched else "DELETE", path, mine)

    # --- artwork -----------------------------------------------------------------------

    async def image(self, item_id: str, kind: str, width: int, height: int,
                    quality: int = 90) -> tuple[bytes, str]:
        """An item's Primary (poster) or Backdrop image, resized by the server."""
        if not valid_id(item_id) or kind not in ("Primary", "Backdrop"):
            raise ValueError("Which image?")
        response = await self._send(
            "GET", f"/Items/{item_id}/Images/{kind}",
            {"maxWidth": width, "maxHeight": height, "quality": quality},
        )
        kind_of = response.headers.get("content-type", "image/jpeg")
        if not kind_of.startswith("image/"):
            raise MediaServerError(f"{self.flavor.name} sent no image", code="bad_response")
        return response.content, kind_of
