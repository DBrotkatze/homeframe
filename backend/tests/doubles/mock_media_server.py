"""A stand-in Jellyfin or Emby over httpx.MockTransport (#354).

It answers the queries Homeframe makes (mediaserver/client.py) the way the
two servers do: the same JSON, Jellyfin's 10.9 per-user paths and its
`Authorization: MediaBrowser Token=...` header, Emby's `/emby` prefix,
`/Users/{id}/...` paths and `X-Emby-Token` header. A request in the other
flavor's form is refused, so a test proves each flavor's differences are
honored. Every title and name is made up.

    MockMediaServer("jellyfin")   10.11.0
    MockMediaServer("emby")       4.9.0.0
"""

from __future__ import annotations

import re
from typing import Any

import httpx

KEY = "test-api-key-0123"  # gitleaks:allow (made up)  # noqa: S105
VERSIONS = {"jellyfin": "10.11.0", "emby": "4.9.0.0"}
NOW = "2026-12-20T12:00:00.0000000Z"


def _ids(kind: str) -> dict[str, str]:
    """Jellyfin's ids are 32 hex digits; Emby's are numbers."""
    if kind == "jellyfin":
        return {name: f"{n:032x}" for n, name in enumerate(
            ("admin", "kid", "movie", "old", "show", "ep1", "ep2", "box", "ep0"), start=0xA1)}
    return {name: str(n) for n, name in enumerate(
        ("admin", "kid", "movie", "old", "show", "ep1", "ep2", "box", "ep0"), start=101)}


class MockMediaServer:
    def __init__(self, kind: str = "jellyfin") -> None:
        self.kind = kind
        self.id = _ids(kind)
        self.down = False
        self.asked: list[tuple[str, str]] = []
        self.played: dict[str, bool] = {}
        self.headers_seen: list[dict[str, str]] = []
        i = self.id
        self.users = [
            {"Id": i["admin"], "Name": "Parent", "Policy": {"IsAdministrator": True}},
            {"Id": i["kid"], "Name": "Kiddo", "Policy": {"IsAdministrator": False}},
        ]
        self.items: list[dict[str, Any]] = [
            {"Id": i["movie"], "Type": "Movie", "Name": "Quiet Snow", "ProductionYear": 2024,
             "DateCreated": "2026-12-18T09:00:00.0000000Z", "RunTimeTicks": 60_000_000_000,
             "ImageTags": {"Primary": "p1"}, "BackdropImageTags": ["b1"],
             "Genres": ["Drama", "Holiday"], "Tags": ["Christmas"], "OfficialRating": "PG",
             "Overview": "A snowed-in town.",
             "UserData": {"Played": False, "PlaybackPositionTicks": 18_000_000_000,
                          "LastPlayedDate": "2026-12-20T10:00:00.0000000Z",
                          "IsFavorite": True}},
            {"Id": i["old"], "Type": "Movie", "Name": "Long Ago", "ProductionYear": 1990,
             "DateCreated": "2025-01-01T00:00:00.0000000Z", "ImageTags": {},
             "Genres": ["Comedy"], "UserData": {"Played": True}},
            {"Id": i["show"], "Type": "Series", "Name": "Harbor Lights", "ProductionYear": 2019,
             "DateCreated": "2026-12-01T00:00:00.0000000Z", "ImageTags": {"Primary": "p2"},
             "Genres": ["Mystery"], "Tags": [],
             "UserData": {"Played": False, "UnplayedItemCount": 2, "IsFavorite": True}},
        ]
        self.episodes: list[dict[str, Any]] = [
            {"Id": i["ep0"], "Type": "Episode", "Name": "Pilot", "SeriesId": i["show"],
             "SeriesName": "Harbor Lights", "ParentIndexNumber": 1, "IndexNumber": 1,
             "SeriesPrimaryImageTag": "p2", "DateCreated": "2026-12-01T00:00:00.0000000Z",
             "UserData": {"Played": True}},
            {"Id": i["ep1"], "Type": "Episode", "Name": "The Tide", "SeriesId": i["show"],
             "SeriesName": "Harbor Lights", "ParentIndexNumber": 2, "IndexNumber": 1,
             "SeriesPrimaryImageTag": "p2", "DateCreated": "2026-12-19T00:00:00.0000000Z",
             "RunTimeTicks": 30_000_000_000, "UserData": {"Played": False}},
            {"Id": i["ep2"], "Type": "Episode", "Name": "The Fog", "SeriesId": i["show"],
             "SeriesName": "Harbor Lights", "ParentIndexNumber": 2, "IndexNumber": 2,
             "SeriesPrimaryImageTag": "p2", "DateCreated": "2026-12-19T00:00:00.0000000Z",
             "RunTimeTicks": 30_000_000_000, "UserData": {"Played": False}},
        ]
        self.boxes = [{"Id": i["box"], "Type": "BoxSet", "Name": "Christmas Movies"}]
        self.box_members = {i["box"]: [i["movie"]]}

    # --- the flavor's rules ------------------------------------------------------------

    @property
    def prefix(self) -> str:
        return "/emby" if self.kind == "emby" else ""

    def _signed_in(self, request: httpx.Request) -> bool:
        if self.kind == "jellyfin":
            found = re.search(r'Token="([^"]*)"', request.headers.get("authorization", ""))
            return bool(request.headers.get("authorization", "").startswith("MediaBrowser ")
                        and found and found.group(1) == KEY)
        return request.headers.get("x-emby-token") == KEY

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    # --- answers -----------------------------------------------------------------------

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.asked.append((request.method, request.url.path))
        self.headers_seen.append(dict(request.headers))
        if self.down:
            raise httpx.ConnectError("refused", request=request)
        path = request.url.path
        if not path.startswith(self.prefix + "/"):
            return httpx.Response(404, text="not here")
        path = path[len(self.prefix):]
        if not self._signed_in(request):
            return httpx.Response(401, text="Unauthorized")
        params = {k.casefold(): v for k, v in request.url.params.items()}
        user = self._user_of(path, params)
        if path == "/System/Info":
            return httpx.Response(200, json={"ServerName": "Den Server", "Id": "srv-1",
                                             "Version": VERSIONS[self.kind]})
        if path == "/Users":
            return httpx.Response(200, json=self.users)
        if path.startswith("/Items/") and "/Images/" in path:
            item, _, kind = path.removeprefix("/Items/").partition("/Images/")
            if kind not in ("Primary", "Backdrop") or item not in self._all_ids():
                return httpx.Response(404)
            return httpx.Response(200, content=f"img:{item}:{kind}".encode(),
                                  headers={"content-type": "image/jpeg"})
        if self.kind == "jellyfin":
            routes = {"/Items": "items", "/UserItems/Resume": "resume"}
            played = re.fullmatch(r"/UserPlayedItems/([^/]+)", path)
        else:
            routes = {f"/Users/{user}/Items": "items", f"/Users/{user}/Items/Resume": "resume"}
            played = re.fullmatch(rf"/Users/{user}/PlayedItems/([^/]+)", path)
        if path in ("/Items", "/UserItems/Resume") and self.kind == "emby":
            return httpx.Response(404, text="Emby keeps these under /Users/{id}")
        if path.startswith("/Users/") and self.kind == "jellyfin" and path != "/Users":
            return httpx.Response(404, text="moved in 10.9")
        if user not in {u["Id"] for u in self.users} and path != "/Shows/NextUp" \
                and not path.startswith("/Shows/"):
            return httpx.Response(400, text="no user")
        if played:
            if request.method not in ("POST", "DELETE"):
                return httpx.Response(405)
            self.played[played.group(1)] = request.method == "POST"
            return httpx.Response(200, json={"Played": request.method == "POST"})
        route = routes.get(path)
        if route == "items":
            return httpx.Response(200, json=self._query(params))
        if route == "resume":
            started = [i for i in self.items + self.episodes
                       if (i.get("UserData") or {}).get("PlaybackPositionTicks")]
            return httpx.Response(200, json={"Items": started})
        if path == "/Shows/NextUp":
            series = params.get("seriesid")
            up = [e for e in self.episodes if not e["UserData"].get("Played")
                  and (not series or e["SeriesId"] == series)][:1]
            return httpx.Response(200, json={"Items": up})
        found = re.fullmatch(r"/Shows/([^/]+)/Episodes", path)
        if found:
            return httpx.Response(200, json={"Items": [
                e for e in self.episodes if e["SeriesId"] == found.group(1)]})
        return httpx.Response(404, text="not found")

    def _user_of(self, path: str, params: dict[str, str]) -> str:
        if self.kind == "jellyfin":
            return params.get("userid", "")
        found = re.match(r"/Users/([^/]+)/", path)
        return found.group(1) if found else params.get("userid", "")

    def _all_ids(self) -> set[str]:
        return {i["Id"] for i in self.items + self.episodes + self.boxes}

    def _query(self, params: dict[str, str]) -> dict[str, Any]:
        kinds = set((params.get("includeitemtypes") or "").split(",")) - {""}
        pool = self.items + self.episodes + self.boxes
        if params.get("parentid"):
            members = self.box_members.get(params["parentid"], [])
            pool = [i for i in pool if i["Id"] in members]
        if kinds:
            pool = [i for i in pool if i["Type"] in kinds]
        filters = set((params.get("filters") or "").split(","))
        if "IsUnplayed" in filters:
            pool = [i for i in pool if not (i.get("UserData") or {}).get("Played")]
        if "IsFavorite" in filters:
            pool = [i for i in pool if (i.get("UserData") or {}).get("IsFavorite")]
        words = (params.get("searchterm") or "").casefold()
        if words:
            pool = [i for i in pool if words in str(i.get("Name") or "").casefold()]
        if params.get("sortby") == "DateCreated":
            pool = sorted(pool, key=lambda i: i.get("DateCreated") or "",
                          reverse=params.get("sortorder") == "Descending")
        start = int(params.get("startindex") or 0)
        limit = int(params.get("limit") or 1000)
        return {"Items": pool[start:start + limit], "TotalRecordCount": len(pool)}
