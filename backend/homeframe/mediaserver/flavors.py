"""What differs between Jellyfin and Emby, and nothing else.

Both answer the same queries with the same JSON (Items, UserData, RunTimeTicks,
ImageTags...). They differ in:

- the sign-in header: Jellyfin documents `Authorization: MediaBrowser
  Token="<key>"` (its older `X-Emby-Token` header is deprecated, and a newer
  server may refuse it); Emby takes `X-Emby-Token: <key>`;
- where the API is: Emby's under `/emby` (its documented base), Jellyfin's at
  the server's root (or the base URL its admin set, which is part of the
  address the household pastes);
- a few per-user paths Jellyfin 10.9 moved out from under `/Users/{id}`:
  the item queries, Continue watching and Mark watched;
- the TV app: Jellyfin's opens a title by an `ItemId` extra on its start
  activity (the one its home-screen channels use); Emby's by an
  `embyatv://tv.emby.embyatv/play/<id>` link (what Emby's forum reports; it
  opens the title's page). Both are the TV app's business (Apps.kt); the
  server only says which app.

Jellyfin 10.9 or later and Emby 4.7 or later.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

#: What Homeframe says it is to the server (Jellyfin's Dashboard → Devices lists it).
CLIENT = "Homeframe"
DEVICE_ID = "homeframe-server"
VERSION = "1"


@dataclass(frozen=True)
class Flavor:
    kind: str  # "jellyfin" | "emby": the id everywhere (config, routes, the TV)
    name: str  # what the household calls it
    prefix: str  # where the API is under the address
    package: str  # its Android TV app
    #: Jellyfin 10.9's per-user paths take the user as a query parameter.
    user_query: bool

    def headers(self, api_key: str) -> dict[str, str]:
        if self.kind == "jellyfin":
            return {
                "Authorization": (
                    f'MediaBrowser Client="{CLIENT}", Device="{CLIENT}", '
                    f'DeviceId="{DEVICE_ID}", Version="{VERSION}", Token="{api_key}"'
                ),
                "Accept": "application/json",
            }
        return {"X-Emby-Token": api_key, "Accept": "application/json"}

    def api_base(self, address: str) -> str:
        """The API's root under the address the household gave (any trailing
        slash, and Emby's `/emby` or a pasted `/web/...` page, taken off first)."""
        base = address.strip().rstrip("/")
        for page in ("/web/index.html", "/web"):
            if base.endswith(page):
                base = base[: -len(page)]
        if self.prefix and base.endswith(self.prefix):
            base = base[: -len(self.prefix)]
        return base + self.prefix

    # --- the per-user paths ------------------------------------------------------

    def items(self, user: str) -> tuple[str, dict[str, Any]]:
        """A query over the user's library."""
        if self.user_query:
            return "/Items", {"userId": user}
        return f"/Users/{user}/Items", {}

    def resume(self, user: str) -> tuple[str, dict[str, Any]]:
        """Continue watching: what the user stopped part-way through."""
        if self.user_query:
            return "/UserItems/Resume", {"userId": user}
        return f"/Users/{user}/Items/Resume", {}

    def played(self, user: str, item_id: str) -> tuple[str, dict[str, Any]]:
        """POST marks the title watched, DELETE unwatched."""
        if self.user_query:
            return f"/UserPlayedItems/{item_id}", {"userId": user}
        return f"/Users/{user}/PlayedItems/{item_id}", {}


JELLYFIN = Flavor("jellyfin", "Jellyfin", "", "org.jellyfin.androidtv", user_query=True)
EMBY = Flavor("emby", "Emby", "/emby", "tv.emby.embyatv", user_query=False)

FLAVORS: dict[str, Flavor] = {f.kind: f for f in (JELLYFIN, EMBY)}
KINDS: tuple[str, ...] = tuple(FLAVORS)


def flavor(kind: str) -> Flavor:
    try:
        return FLAVORS[kind]
    except KeyError:
        raise ValueError(f"{kind!r} is not Jellyfin or Emby") from None
