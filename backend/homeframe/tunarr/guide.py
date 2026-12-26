"""Tunarr's channels and guide as the screens show them: what is on now and next.

Pure functions over Tunarr's own shapes (client.py), so the tests feed them
recorded answers. A program is one of Tunarr's lineup items:

    content   a film or an episode (`program`: its title, show, season, episode)
    custom    a custom show's item, the same with one more wrapper
    flex      filler between programs (the channel's "flex" title, if it has one)
    redirect  the time handed to another channel
"""

from __future__ import annotations

from typing import Any


def _text(value: Any) -> str:
    return str(value).strip() if isinstance(value, (str, int, float)) and value != "" else ""


def _number(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(value)
    return None


#: The longest program description sent to the TVs (the guide's details panel shows three lines).
SUMMARY_CHARS = 320


def summary_of(value: Any) -> str:
    """A program's description, cut at a word near SUMMARY_CHARS."""
    text = " ".join(_text(value).split())
    if len(text) <= SUMMARY_CHARS:
        return text
    cut = text[:SUMMARY_CHARS].rsplit(" ", 1)[0].rstrip(",;:-")
    return f"{cut}\u2026"


def _plex_key(item: Any) -> str:
    """The Plex rating key Tunarr keeps for a program it took from Plex, else ""."""
    if not isinstance(item, dict) or item.get("sourceType") not in (None, "plex"):
        return ""
    for ident in item.get("identifiers") or []:
        if isinstance(ident, dict) and ident.get("type") == "plex":
            key = _text(ident.get("id"))
            if key.isdigit():
                return key
    return ""


def art_of(program: dict[str, Any]) -> str:
    """The program's backdrop on this server (`/plex/image/<key>/art`, the same route the
    Plex rows use): the show's for an episode, the film's own otherwise. "" for a program
    Tunarr did not take from Plex. The TV adds its token, like every hub picture."""
    show = program.get("show") if isinstance(program.get("show"), dict) else None
    key = (_plex_key(show) if show else "") or _plex_key(program)
    return f"/plex/image/{key}/art" if key else ""


def program_of(
    item: dict[str, Any], channel: dict[str, Any] | None = None
) -> dict[str, Any] | None:
    """One guide item as {kind, title, subtitle, year, start, stop, summary, art}; None when it
    has no times."""
    start, stop = item.get("start"), item.get("stop")
    if not isinstance(start, (int, float)) or not isinstance(stop, (int, float)) or stop <= start:
        return None
    kind = str(item.get("type") or "")
    out: dict[str, Any] = {"kind": kind, "start": int(start), "stop": int(stop),
                           "title": "", "subtitle": ""}
    if kind in ("content", "custom"):
        program = item.get("program") or {}
        if kind == "custom" and isinstance(program.get("program"), dict):
            program = program["program"]
        out["kind"] = "content"
        kind_of = str(program.get("type") or "")
        show = program.get("show") if isinstance(program.get("show"), dict) else {}
        season = program.get("season") if isinstance(program.get("season"), dict) else {}
        title = _text(program.get("title"))
        if kind_of == "episode" and _text(show.get("title")):
            out["title"] = _text(show.get("title"))
            season_no = _number(season.get("index"))
            episode_no = _number(program.get("episodeNumber"))
            out["season"] = season_no
            out["episode"] = episode_no
            out["subtitle"] = title
        else:
            out["title"] = title
            year = _number(program.get("year"))
            if year:
                out["year"] = year
        out["type"] = kind_of
        summary = summary_of(program.get("summary"))
        if summary:
            out["summary"] = summary
        art = art_of(program)
        if art:
            out["art"] = art
    elif kind == "flex":
        out["title"] = _text((channel or {}).get("guideFlexTitle"))
    elif kind == "redirect":
        out["title"] = _text(item.get("channelName"))
    return out


def lineup(
    guide_channel: dict[str, Any], channel: dict[str, Any] | None = None
) -> list[dict[str, Any]]:
    """A channel's programs in order of start."""
    items = guide_channel.get("programs") if isinstance(guide_channel, dict) else None
    out = [p for p in (program_of(i, channel) for i in items or [] if isinstance(i, dict)) if p]
    return sorted(out, key=lambda p: p["start"])


def now_next(
    programs: list[dict[str, Any]], now_ms: float
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """What is on at `now_ms`, and what comes after it."""
    for index, program in enumerate(programs):
        if program["start"] <= now_ms < program["stop"]:
            later = programs[index + 1] if index + 1 < len(programs) else None
            return program, later
        if program["start"] > now_ms:
            return None, program
    return None, None


def channel_list(channels: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The channels the screens show, by number: a stealth channel (hidden from
    Tunarr's own guide and playlist) is left out here too."""
    out = []
    for channel in channels:
        if channel.get("stealth") is True:
            continue
        channel_id = _text(channel.get("id"))
        if not channel_id:
            continue
        out.append({
            "id": channel_id,
            "number": _number(channel.get("number")),
            "name": _text(channel.get("name")) or channel_id,
            "group": _text(channel.get("groupTitle")),
        })
    return sorted(out, key=lambda c: (c["number"] is None, c["number"] or 0, c["name"].casefold()))


def icon_of(channel: dict[str, Any]) -> str:
    """The channel's own icon as Tunarr keeps it (`icon.path`: an address, or a
    path on Tunarr), "" when the channel has none."""
    icon = channel.get("icon")
    path = icon.get("path") if isinstance(icon, dict) else None
    return path.strip() if isinstance(path, str) else ""


def soonest_change(lineups: dict[str, list[dict[str, Any]]], now_ms: float) -> float | None:
    """When the first program on now ends, on any channel (epoch ms)."""
    ends = [
        program["stop"]
        for programs in lineups.values()
        for program in programs
        if program["start"] <= now_ms < program["stop"]
    ]
    return min(ends) if ends else None
