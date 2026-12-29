"""Leave-by for calendar events, worked out (pure: no Home Assistant, no clock of its own).

An event counts when it is timed, has a place you drive to (not a video call's
link), and starts within `LOOKAHEAD`. Who goes is who the event names
("Alex: dentist", "Sam and Alex swim"), with the calendar's owner when it is
one person's; with nobody named, everyone whose calendar it is. Home
Assistant's events carry no attendees, so a shared house calendar says who
it is for in the admin (Appearance `calendar_goers`, #365, `with_shared`):
everyone, the people chosen (both as if it were theirs), or only the people
the title names. A shared calendar not chosen there names nobody.

How loud, by how long until it is time to leave (`stage`):

    more than an hour     nothing yet
    an hour to 15 min     "ahead": a quiet line on the walls
    15 to 5 min           "soon": the wall's line leads, the face is marked, a TV chip
    5 min to 5 min past   "now":  "time to leave", the TV chip once more
    later than that       nothing: a late start is not nagged

A leave-by item, as the walls and TVs are sent it:

    {"person": "person.alex", "name": "Alex", "event": "Dentist",
     "location": "12 Main St", "start_ms": ..., "at_ms": ..., "minutes": 25,
     "source": "sensor" | "lookup", "stage": "ahead" | "soon" | "now", "key": ...}
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from homeframe.brief.assemble import event_start
from homeframe.core.calendar_filter import shown

#: How far ahead an event is looked at (and its drive looked up).
LOOKAHEAD = timedelta(hours=3)
#: The leave-by shows from this long before it is time to leave.
SHOW_BEFORE = timedelta(minutes=60)
#: Under this, it leads the wall's lines and reaches the TVs.
SOON = timedelta(minutes=15)
#: Under this, it is time to leave.
NOW = timedelta(minutes=5)
#: "Time to leave" stays this long past the time, then the leave-by goes.
GRACE = timedelta(minutes=5)

STAGES = ("ahead", "soon", "now")

# A place that is a link or a video call is nowhere to drive to.
_ONLINE = re.compile(
    r"https?://|www\.|zoom\.us|meet\.google|teams\.microsoft|teams\.live|webex|whereby\.com"
    r"|\b(?:online|virtual|zoom|teams|facetime|phone call|video call)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class Goer:
    """A household person as the leave-by reads them: who, what names them, whose calendars."""

    entity_id: str
    name: str
    words: tuple[str, ...]
    calendars: tuple[str, ...]


def with_shared(people: Iterable[Goer], shared: Mapping[str, Any]) -> list[Goer]:
    """The people, each with the shared calendars that are theirs too: one for
    "everyone", or one that chose them. A "title" calendar is nobody's (only the
    names in an event's title go)."""
    out = []
    for person in people:
        extra = []
        for calendar, goers in shared.items():
            who = _field(goers, "who")
            chosen = _field(goers, "people") or ()
            if who == "everyone" or (who == "people" and person.entity_id in chosen):
                extra.append(calendar)
        calendars = tuple(dict.fromkeys([*person.calendars, *extra]))
        out.append(Goer(person.entity_id, person.name, person.words, calendars))
    return out


def _field(value: Any, name: str) -> Any:
    return value.get(name) if isinstance(value, Mapping) else getattr(value, name, None)


def drivable(location: str) -> bool:
    """A place someone drives to: not empty, not a link or a video call."""
    text = location.strip()
    return bool(text) and not _ONLINE.search(text)


def place_of(location: Any) -> str:
    """The event's place as one line, the way a route lookup is asked for it."""
    return re.sub(r"\s+", " ", str(location or "")).strip()[:160]


def upcoming(
    events: Iterable[Mapping[str, Any]], now: datetime, hide: Iterable[str] = ()
) -> list[dict[str, Any]]:
    """Timed events with a drivable place starting after `now` and within
    `LOOKAHEAD`, soonest first, each once (the same title at the same time on
    two calendars is one event, with both calendars)."""
    hide = list(hide)
    found: dict[tuple[str, int], dict[str, Any]] = {}
    for event in events:
        title = str(event.get("summary") or "").strip()
        location = place_of(event.get("location"))
        if not title or not drivable(location) or not shown(dict(event), hide):
            continue
        start, all_day = event_start(event.get("start"))
        if all_day or not isinstance(start, datetime):
            continue
        if not (now < start <= now + LOOKAHEAD):
            continue
        start_ms = int(start.timestamp() * 1000)
        key = (title.casefold(), start_ms)
        calendar = str(event.get("calendar") or "")
        if key in found:
            if calendar and calendar not in found[key]["calendars"]:
                found[key]["calendars"].append(calendar)
            continue
        found[key] = {
            "title": title[:120],
            "location": location,
            "start": start,
            "start_ms": start_ms,
            "calendars": [calendar] if calendar else [],
            "uid": str(event.get("uid") or ""),
        }
    return sorted(found.values(), key=lambda e: e["start_ms"])


def _names(text: str, word: str) -> bool:
    if not word:
        return False
    return re.search(rf"(?<!\w){re.escape(word)}(?!\w)", text, re.IGNORECASE) is not None


def goers(event: Mapping[str, Any], people: Iterable[Goer]) -> list[str]:
    """Who is going: the people the title names, with the calendar's owner when
    it is one person's; with nobody named, everyone whose calendar it is."""
    people = list(people)
    calendars = set(event.get("calendars") or [])
    owners = [p for p in people if calendars & set(p.calendars)]
    title = str(event.get("title") or "")
    named = [p for p in people if any(_names(title, w) for w in p.words)]
    if not named:
        return [p.entity_id for p in owners]
    going = list(named)
    # On one person's own calendar ("Take Alex to the dentist", on Sam's): Sam goes too.
    for calendar in sorted(calendars):
        whose = [p for p in people if calendar in p.calendars]
        if len(whose) == 1 and whose[0] not in going:
            going.append(whose[0])
    return [p.entity_id for p in going]


def stage(at: datetime, now: datetime) -> str | None:
    """How loud: "ahead", "soon", "now", or None (not yet, or late)."""
    left = at - now
    if left > SHOW_BEFORE:
        return None
    if left > SOON:
        return "ahead"
    if left > NOW:
        return "soon"
    if left >= -GRACE:
        return "now"
    return None


def key_of(entity_id: str, event: Mapping[str, Any]) -> str:
    """A stable key for one person's leave-by for one event (the TV chip's)."""
    raw = f"{event.get('uid') or event.get('title')}|{event.get('start_ms')}"
    digest = hashlib.sha1(raw.encode(), usedforsecurity=False).hexdigest()[:12]
    return f"leave-{entity_id.split('.', 1)[-1]}-{digest}"[:120]


def item(
    event: Mapping[str, Any],
    *,
    entity_id: str,
    name: str,
    minutes: float,
    source: str,
    now: datetime,
) -> dict[str, Any] | None:
    """One person's leave-by for one event, or None when it is not time to say it."""
    start: datetime = event["start"]
    if start <= now or minutes <= 0:
        return None
    at = start - timedelta(minutes=round(minutes))
    said = stage(at, now)
    if said is None:
        return None
    return {
        "key": key_of(entity_id, event),
        "person": entity_id,
        "name": name,
        "event": event["title"],
        "location": event["location"],
        "start_ms": event["start_ms"],
        "at_ms": int(at.timestamp() * 1000),
        "minutes": round(minutes),
        "source": source,
        "stage": said,
    }


def restage(leave: Mapping[str, Any], now: datetime) -> dict[str, Any] | None:
    """An item worked out earlier, as it stands at `now`: its stage again, or None once gone."""
    at = datetime.fromtimestamp(leave["at_ms"] / 1000, tz=now.tzinfo)
    if leave["start_ms"] <= now.timestamp() * 1000:
        return None
    said = stage(at, now)
    return {**leave, "stage": said} if said else None
