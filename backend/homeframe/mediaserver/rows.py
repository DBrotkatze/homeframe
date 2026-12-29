"""The TV rows from what Jellyfin or Emby answered: pure, so they are tested
on recorded shapes without a server.

A poster is the card the TV app draws for a Plex row (HomeUi.kt), the same
field names, plus `server` (which app opens it):

    rating_key      the item to open (an episode for a show's card)
    server          "jellyfin" | "emby"
    title, year     the movie's or the show's
    type            "movie" | "episode" | "show"
    poster          this server's copy of the artwork (`/media/<kind>/image/<id>/poster`)
    progress, left_min   how far in, when started
    episode, episode_title, show_rating_key   for an episode
    added           when it came into the library (epoch seconds)
    viewed_at       when it was last watched (Continue watching)

The rows:

    new         unwatched movies and episodes added in the last 45 days, one
                card per show (its newest episode), newest first
    continue    what was stopped part-way through (the server's Resume)
    next_up     each show's next episode (the server's Next up)
    favorites   the user's favorite movies and shows
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

#: 100-nanosecond ticks, the unit of RunTimeTicks and PlaybackPositionTicks.
TICKS_PER_SECOND = 10_000_000
NEW_DAYS = 45
ROW_MAX = 20
SUMMARY_MAX = 420

Item = dict[str, Any]


def _int(value: Any) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def when(text: Any) -> float | None:
    """An ISO date the servers send ("2026-12-01T10:00:00.0000000Z") as epoch seconds."""
    if not isinstance(text, str) or not text:
        return None
    raw = text.strip().replace("Z", "+00:00")
    # .NET writes seven fractional digits; Python 3.10 reads exactly three or six.
    if "." in raw:
        head, _, rest = raw.partition(".")
        zone_at = next((i for i, c in enumerate(rest) if not c.isdigit()), len(rest))
        digits, zone = rest[:zone_at], rest[zone_at:]
        raw = f"{head}.{digits[:6].ljust(6, '0')}{zone}"
    try:
        found = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if found.tzinfo is None:
        return None
    return found.timestamp()


def _user(item: Item) -> dict[str, Any]:
    found = item.get("UserData")
    return found if isinstance(found, dict) else {}


def progress(item: Item) -> dict[str, Any]:
    """How far in, for the poster's bar: nothing when not started."""
    run = _int(item.get("RunTimeTicks")) or 0
    at = _int(_user(item).get("PlaybackPositionTicks")) or 0
    if not run or not at:
        return {}
    return {"progress": round(min(at / run, 1.0), 3),
            "left_min": max(1, round((run - at) / TICKS_PER_SECOND / 60))}


def poster(kind: str, item: Item) -> str:
    """Where a TV loads the card's poster: the show's for an episode."""
    if item.get("Type") == "Episode" and item.get("SeriesId") and item.get("SeriesPrimaryImageTag"):
        return f"/media/{kind}/image/{item['SeriesId']}/poster"
    tags = item.get("ImageTags") if isinstance(item.get("ImageTags"), dict) else {}
    return f"/media/{kind}/image/{item['Id']}/poster" if tags.get("Primary") else ""


def art(kind: str, item: Item) -> str:
    if item.get("BackdropImageTags"):
        return f"/media/{kind}/image/{item['Id']}/art"
    parent = item.get("ParentBackdropItemId")
    if parent and item.get("ParentBackdropImageTags"):
        return f"/media/{kind}/image/{parent}/art"
    return ""


def episode_label(item: Item) -> str:
    season, number = _int(item.get("ParentIndexNumber")), _int(item.get("IndexNumber"))
    return f"S{season}E{number}" if season is not None and number is not None else ""


def card(kind: str, item: Item) -> dict[str, Any] | None:
    """One poster for the TV, or None for what is not a movie, show or episode."""
    of = item.get("Type")
    if not item.get("Id") or of not in ("Movie", "Episode", "Series"):
        return None
    out: dict[str, Any] = {
        "rating_key": str(item["Id"]),
        "server": kind,
        "type": {"Movie": "movie", "Episode": "episode", "Series": "show"}[of],
        "poster": poster(kind, item),
        **progress(item),
    }
    if of == "Episode":
        out.update(
            title=item.get("SeriesName") or item.get("Name") or "",
            year=None,
            episode=episode_label(item),
            episode_title=item.get("Name") or "",
            show_rating_key=str(item.get("SeriesId") or ""),
        )
    else:
        out.update(title=item.get("Name") or "", year=_int(item.get("ProductionYear")))
    added = when(item.get("DateCreated"))
    if added:
        out["added"] = added
    viewed = when(_user(item).get("LastPlayedDate"))
    if viewed:
        out["viewed_at"] = viewed
    return out


def cards(kind: str, items: list[Item], limit: int = ROW_MAX) -> list[dict[str, Any]]:
    out = []
    for item in items:
        found = card(kind, item)
        if found is not None:
            out.append(found)
        if len(out) >= limit:
            break
    return out


def new(kind: str, items: list[Item], now: float, limit: int = ROW_MAX) -> list[dict[str, Any]]:
    """New: unwatched and added in the last NEW_DAYS, one card per show, newest first."""
    cutoff = now - NEW_DAYS * 86400
    seen: set[str] = set()
    out = []
    for item in sorted(items, key=lambda i: -(when(i.get("DateCreated")) or 0)):
        if _user(item).get("Played"):
            continue
        added = when(item.get("DateCreated"))
        if not added or added < cutoff:
            continue
        show = str(item.get("SeriesId") or "")
        if item.get("Type") == "Episode":
            if not show or show in seen:
                continue
            seen.add(show)
        found = card(kind, item)
        if found is not None:
            out.append(found)
        if len(out) >= limit:
            break
    return out


def details(kind: str, item: Item) -> dict[str, Any]:
    """What a preview says of a title (the TV's search and the seasons' admin preview)."""
    return {
        "rating_key": str(item.get("Id") or ""),
        "summary": str(item.get("Overview") or "")[:SUMMARY_MAX],
        "genres": [str(g) for g in item.get("Genres") or [] if isinstance(g, str)][:3],
        "content_rating": str(item.get("OfficialRating") or ""),
        "minutes": round((_int(item.get("RunTimeTicks")) or 0) / TICKS_PER_SECOND / 60) or None,
        "art": art(kind, item),
    }


def library_item(kind: str, item: Item) -> dict[str, Any] | None:
    """One movie or show as the seasons see it (seasons/plex.py `library_item`'s shape)."""
    of = item.get("Type")
    if of not in ("Movie", "Series") or not item.get("Id"):
        return None
    user = _user(item)
    if of == "Movie":
        watched = bool(user.get("Played"))
    else:
        watched = bool(user.get("Played")) or (
            _int(user.get("UnplayedItemCount")) == 0 and bool(user.get("PlayedPercentage")))
    tags = item.get("ImageTags") if isinstance(item.get("ImageTags"), dict) else {}
    return {
        "rating_key": str(item["Id"]),
        "server": kind,
        "type": "movie" if of == "Movie" else "show",
        "title": str(item.get("Name") or ""),
        "year": _int(item.get("ProductionYear")),
        "summary": str(item.get("Overview") or "")[:1000],
        "genres": [str(g) for g in item.get("Genres") or [] if isinstance(g, str)],
        "labels": [str(t) for t in item.get("Tags") or [] if isinstance(t, str)],
        "collections": [],
        "content_rating": str(item.get("OfficialRating") or ""),
        "watched": watched,
        "added_at": int(when(item.get("DateCreated")) or 0),
        # Any non-empty thumb says "has a poster" to the seasons (service.py).
        "thumb": "Primary" if tags.get("Primary") else "",
    }
