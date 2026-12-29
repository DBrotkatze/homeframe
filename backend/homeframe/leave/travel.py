"""How long the drive to an event is, from home.

In this order, the first that answers:

1. **A commute sensor of the person's** whose place the event names
   (People → a person's brief → Commutes: "Office", with a Waze or Google
   Maps travel-time sensor). Home Assistant keeps these up to date with
   traffic, so they cost nothing to read.
2. **An on-demand lookup** through Home Assistant's Waze Travel Time
   integration (`waze_travel_time.get_travel_times`, Home Assistant 2024.9
   and later): from the house's home location to the event's place, with
   live traffic. Waze needs no API key; the house only has to have added the
   integration once (any route will do: its service is what is used). Without
   it, or without Home Assistant, this step is skipped.
3. **The person's own travel-time sensor** (the morning brief's: minutes to
   wherever they usually go), as the brief has always used it.

Lookups are kept cheap and polite: only for events starting within the next
few hours (model.LOOKAHEAD), one answer per place kept `FRESH_SECONDS` (so a
traffic change shows within that), a failed one not asked again for
`FAILED_SECONDS`, at most `PER_HOUR` a hour for the whole house and none
more than `PER_MINUTE` in any minute. A Home Assistant without the service is not
asked again for `MISSING_SECONDS`.

Only the event's place and the house's home location go to Waze, through the
house's own Home Assistant; nothing is sent while the feature is off.
"""

from __future__ import annotations

import time
from collections import deque
from collections.abc import Awaitable, Callable, Iterable, Mapping
from dataclasses import dataclass
from typing import Any

from homeframe.brief.assemble import travel_minutes
from homeframe.core.logging import get_logger

log = get_logger(__name__)

#: One answer per place is good for this long; traffic changes show after it.
FRESH_SECONDS = 10 * 60
#: A place that found no route is not asked again for this long.
FAILED_SECONDS = 30 * 60
#: When a lookup fails, a good answer this recent still stands.
KEEP_SECONDS = 30 * 60
#: Lookups for the whole house in any hour.
PER_HOUR = 30
#: Lookups in any minute (a few places at once on a busy morning).
PER_MINUTE = 5
#: A Home Assistant without the service is not asked again for this long.
MISSING_SECONDS = 30 * 60
#: Places remembered at once.
MAX_PLACES = 64

#: Waze's regions (Home Assistant's waze_travel_time REGIONS), by the house's country.
_NORTH_AMERICA = frozenset("CA MX GT BZ SV HN NI CR PA CU DO HT JM PR BS TT BB".split())
_AUSTRALIA = frozenset({"AU", "NZ"})

Lookup = Callable[[str, str, str], Awaitable[float | None]]
States = Callable[[str | None], Mapping[str, Any] | None]


def waze_region(country: str) -> str:
    """The Waze server region for the house's country (ISO 3166)."""
    country = (country or "").upper()
    if country == "US":
        return "us"
    if country in _NORTH_AMERICA:
        return "na"
    if country == "IL":
        return "il"
    if country in _AUSTRALIA:
        return "au"
    return "eu"


def route_minutes(result: Any) -> float | None:
    """The quickest route's minutes from `get_travel_times`' response, or None."""
    response = (result or {}).get("response", result) if isinstance(result, dict) else None
    routes = (response or {}).get("routes") if isinstance(response, dict) else None
    best: float | None = None
    for route in routes or []:
        if not isinstance(route, dict):
            continue
        value = route.get("duration")
        if isinstance(value, bool) or not isinstance(value, int | float):
            continue
        if 0 < value < 24 * 60 and (best is None or value < best):
            best = float(value)
    return best


def _missing(exc: BaseException) -> bool:
    text = str(exc).casefold()
    return "not found" in text or "unknown service" in text or "not connected" in text


def ha_lookup(ha: Any) -> Lookup:
    """Waze through Home Assistant, live traffic."""

    async def lookup(origin: str, destination: str, region: str) -> float | None:
        result = await ha.send_command(
            "call_service",
            domain="waze_travel_time",
            service="get_travel_times",
            service_data={
                "origin": origin, "destination": destination, "region": region, "realtime": True,
            },
            return_response=True,
        )
        return route_minutes(result)

    return lookup


@dataclass
class _Answer:
    minutes: float | None
    at: float


def _key(place: str) -> str:
    return " ".join(place.casefold().split())


def _goes_to(event: Mapping[str, Any], words: Iterable[str]) -> bool:
    text = f"{event.get('location') or ''} {event.get('title') or ''}".casefold()
    return any(word and word.casefold() in text for word in words)


class TravelTimes:
    def __init__(
        self,
        *,
        lookup: Lookup | None = None,
        home: Callable[[], tuple[float, float] | None] | None = None,
        country: Callable[[], str] | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        from homeframe.core import timezone

        self._lookup = lookup
        self._home = home or timezone.ha_home
        self._country = country or timezone.ha_country
        self._clock = clock
        self._answers: dict[str, _Answer] = {}
        self._calls: deque[float] = deque()
        self._off_until = 0.0

    # --- the lookup ---------------------------------------------------------------

    def _may_ask(self, now: float) -> bool:
        if self._lookup is None or now < self._off_until:
            return False
        while self._calls and now - self._calls[0] > 3600:
            self._calls.popleft()
        if len(self._calls) >= PER_HOUR:
            return False
        return sum(now - at < 60 for at in self._calls) < PER_MINUTE

    async def looked_up(self, place: str) -> float | None:
        """The drive's minutes from home to `place`, from the last answer or a new lookup."""
        key = _key(place)
        if not key:
            return None
        now = self._clock()
        held = self._answers.get(key)
        if held is not None:
            good_for = FRESH_SECONDS if held.minutes is not None else FAILED_SECONDS
            if now - held.at < good_for:
                return held.minutes
        stale = held.minutes if held is not None and now - held.at < KEEP_SECONDS else None
        home = self._home()
        if home is None or not self._may_ask(now):
            return stale
        self._calls.append(now)
        origin = f"{home[0]},{home[1]}"
        try:
            minutes = await self._lookup(origin, place, waze_region(self._country()))  # type: ignore[misc]
        except Exception as exc:  # noqa: BLE001 - no route is no leave-by from a lookup
            if _missing(exc):
                self._off_until = now + MISSING_SECONDS
            log.info("leave_lookup_failed", error=str(exc) or type(exc).__name__)
            if stale is not None:
                return stale
            minutes = None
        self._answers[key] = _Answer(minutes, now)
        while len(self._answers) > MAX_PLACES:
            self._answers.pop(next(iter(self._answers)))
        return minutes

    # --- the drive for one person's event ---------------------------------------------

    async def minutes_for(
        self, record: Any, event: Mapping[str, Any], state: States
    ) -> tuple[float, str] | None:
        """(minutes, "sensor" | "lookup") for this person's drive to `event`, or None."""
        brief = getattr(record, "brief", None)
        for commute in getattr(brief, "commutes", None) or []:
            minutes = travel_minutes(state(commute.sensor))
            if minutes is not None and _goes_to(event, [commute.name, *commute.keywords]):
                return minutes, "sensor"
        looked = await self.looked_up(str(event.get("location") or ""))
        if looked is not None:
            return looked, "lookup"
        minutes = travel_minutes(state(getattr(brief, "travel_time", None)))
        if minutes is not None:
            return minutes, "sensor"
        return None
