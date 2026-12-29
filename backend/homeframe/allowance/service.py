"""What a person has left of a kind today, and the moves that change it.

The shared ledger behind TV time (#344), console time (#341) and internet
time (#345). Its whole interface, for a kind's own module:

- `state(person, kind)`: the day as it stands, `limited` False when the
  person has no allowance of that kind (no limit: a grown-up, or a kid the
  parents left free). `left_s` is what the enforcement counts down from, and
  `open` whether the kind may be used now at all (time left, and the gate).
- `use(person, kind, seconds)`: the enforcement reports time used.
- `grant(...)`: minutes added today, by a reward, a grown-up or the admin.
- `open_gate(...)`: a grown-up lets the time start before the chores are done.
- `on_change(callback)`: told `(person, kind)` after any of it, and
  `(person, None)` when a person's chores changed (the gate may have moved).

Locks: this service never holds its own lock while it asks the chores
service anything, so the chores service may call in here under its lock.
"""

from __future__ import annotations

import secrets
import threading
from collections.abc import Callable
from datetime import date, datetime, time, timedelta
from typing import Any

from homeframe.allowance.model import (
    KINDS,
    Allowance,
    AllowanceEntry,
    AllowanceSetup,
    Source,
)
from homeframe.allowance.store import AllowanceStore
from homeframe.core.logging import get_logger
from homeframe.ha.config import CONFIG_COLLECTION, HA_SCHEMA_VERSION

log = get_logger(__name__)

#: The most one report may say was used: a TV that was off the network for a
#: while sends what it counted in one go, but never more than an hour of it.
MOST_PER_REPORT = 3600
#: How many days back a report may name: a TV that was offline over midnight
#: sends yesterday's part as yesterday's. Older than this counts for nothing.
MOST_DAYS_BACK = 1

Listener = Callable[[str, str | None], None]


class AllowanceError(Exception):
    """A refusal a person can read, as the chores' are (chores/service.py)."""

    def __init__(self, code: str, message: str, status: int = 409) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


class AllowanceService:
    def __init__(self, ctx, *, clock: Callable[[], datetime] | None = None) -> None:
        self._ctx = ctx
        self._store = AllowanceStore(
            ctx.store.collection(CONFIG_COLLECTION, current_version=HA_SCHEMA_VERSION))
        self._clock = clock or (lambda: datetime.now().astimezone())
        self._lock = threading.RLock()
        self._listeners: list[Listener] = []

    @property
    def store(self) -> AllowanceStore:
        return self._store

    def now(self) -> datetime:
        return self._clock()

    # --- the setup ---------------------------------------------------------

    def setup(self) -> AllowanceSetup:
        return self._store.setup()

    def save_rule(self, rule: Allowance) -> Allowance:
        with self._lock:
            setup = self._store.setup()
            kept = [a for a in setup.allowances if (a.person, a.kind) != (rule.person, rule.kind)]
            setup.allowances = [*kept, rule]
            self._store.save_setup(AllowanceSetup.model_validate(setup.model_dump()))
        self._tell(rule.person, rule.kind)
        return rule

    def remove_rule(self, person: str, kind: str) -> bool:
        with self._lock:
            setup = self._store.setup()
            kept = [a for a in setup.allowances if (a.person, a.kind) != (person, kind)]
            if len(kept) == len(setup.allowances):
                return False
            setup.allowances = kept
            self._store.save_setup(setup)
        self._tell(person, kind)
        return True

    def save_options(self, *, warn_minutes: int) -> AllowanceSetup:
        with self._lock:
            setup = self._store.setup()
            setup.warn_minutes = warn_minutes
            self._store.save_setup(AllowanceSetup.model_validate(setup.model_dump()))
        for rule in setup.allowances:
            self._tell(rule.person, rule.kind)
        return setup

    def people_of(self, kind: str) -> list[str]:
        """Who has an active allowance of `kind`."""
        return [a.person for a in self._store.setup().allowances if a.kind == kind and a.active]

    # --- the day -----------------------------------------------------------

    @staticmethod
    def _slot(days: dict[str, Any], day: str, person: str, kind: str) -> dict[str, Any]:
        return days.setdefault(day, {}).setdefault(person, {}).setdefault(kind, {})

    def _chores_left(self, person: str) -> int:
        """Their chores and routines due by now and not done (chores/service.py)."""
        try:
            from homeframe.chores.service import chores_of

            return chores_of(self._ctx).chores_left(person)
        except Exception as exc:  # noqa: BLE001 - no chores: no gate to keep shut
            log.warning("allowance_chores_unread", person=person, error=str(exc))
            return 0

    def state(self, person: str, kind: str, *, chores_left: int | None = None) -> dict[str, Any]:
        """The day as it stands for `person`'s `kind`. `chores_left` may be
        given by a caller that already counted them (the chores chart)."""
        setup = self._store.setup()
        rule = setup.rule(person, kind)
        if rule is None:
            return {"person": person, "kind": kind, "limited": False, "open": True}
        if rule.chores_first and chores_left is None:
            chores_left = self._chores_left(person)
        with self._lock:
            now = self._clock()
            day = now.date().isoformat()
            slot = (self._store.days().get(day) or {}).get(person, {}).get(kind, {})
            added = [e for e in self._store.ledger()
                     if e.day == day and e.person == person and e.kind == kind]
        return self._state(setup, rule, now, slot, added, chores_left or 0)

    @staticmethod
    def _state(setup: AllowanceSetup, rule: Allowance, now: datetime, slot: dict[str, Any],
               added: list[AllowanceEntry], chores_left: int) -> dict[str, Any]:
        base = rule.minutes_on(now.weekday())
        earned = sum(e.minutes for e in added if e.source == "reward")
        extra = sum(e.minutes for e in added if e.source != "reward")
        allowed = max(0, base + earned + extra)
        used_s = max(0, int(slot.get("used") or 0))
        left_s = max(0, allowed * 60 - used_s)
        gate_by = slot.get("gate")
        gate_open = not rule.chores_first or chores_left == 0 or bool(gate_by)
        ends = AllowanceService._ends(rule, now, added, setup.warn_minutes)
        bedtime_up = False
        if ends is not None:
            until_s = max(0, int((ends - now).total_seconds()))
            bedtime_up = until_s == 0
            left_s = min(left_s, until_s)
        return {
            "person": rule.person,
            "kind": rule.kind,
            "limited": True,
            "day": now.date().isoformat(),
            "base": base,
            "earned": earned,
            "extra": extra,
            "allowed": allowed,
            "used_s": used_s,
            "used": used_s // 60,
            "left_s": left_s,
            # Rounded up: the last seconds still say "1 min left", never 0.
            "left": (left_s + 59) // 60,
            "chores_first": rule.chores_first,
            "chores_left": chores_left if rule.chores_first else 0,
            "gate_open": gate_open,
            **({"gate_by": gate_by} if gate_by else {}),
            "open": gate_open and left_s > 0,
            "warn_minutes": setup.warn_minutes,
            # Bedtime (#367): when today's time ends whatever is left, and
            # whether it has; `ends_at` is later than bedtime when a grown-up
            # added minutes after it.
            **({"bedtime": rule.bedtime, "ends_at": ends.isoformat(timespec="seconds"),
                "bedtime_up": bedtime_up} if ends is not None else {}),
            # Until when bedtime lasts in the morning (#345), when it does.
            **({"morning": rule.morning} if rule.morning and ends is not None else {}),
        }

    @staticmethod
    def _ends(rule: Allowance, now: datetime, added: list[AllowanceEntry],
              warn_minutes: int) -> datetime | None:
        """When `rule`'s bedtime ends today's time: bedtime itself, or later
        when a grown-up added minutes in the heads-up before it or after it.
        Those move the end later by as many minutes, from the end or from when
        they were added, whichever is later. None without a bedtime."""
        if not rule.bedtime:
            return None
        hours, mins = (int(part) for part in rule.bedtime.split(":"))
        ends = datetime.combine(now.date(), time(hours, mins), tzinfo=now.tzinfo)
        bedtime = ends
        morning = AllowanceService._morning(rule, now)
        if morning is not None:
            # Still last night's bedtime (#345): over since midnight, unless a
            # grown-up added minutes since then.
            ends = bedtime = datetime.combine(now.date(), time(0, 0), tzinfo=now.tzinfo)
            warn_minutes = 0
        for entry in sorted(added, key=lambda e: e.at):
            if entry.source == "reward" or entry.minutes <= 0:
                continue
            try:
                at = datetime.fromisoformat(entry.at)
            except ValueError:
                continue
            if at.tzinfo is None:
                at = at.replace(tzinfo=now.tzinfo)
            if at >= bedtime - timedelta(minutes=warn_minutes):
                ends = max(ends, at) + timedelta(minutes=entry.minutes)
        return ends

    @staticmethod
    def _morning(rule: Allowance, now: datetime) -> datetime | None:
        """When last night's bedtime ends this morning, while it still lasts
        (`rule.morning`, #345); None any other time."""
        if not rule.bedtime or not rule.morning:
            return None
        hours, mins = (int(part) for part in rule.morning.split(":"))
        morning = datetime.combine(now.date(), time(hours, mins), tzinfo=now.tzinfo)
        return morning if now < morning else None

    def summary(self, person: str, *, chores_left: int | None = None) -> dict[str, dict[str, Any]]:
        """Every limited kind of `person`'s, by kind: what the chores chart shows."""
        kinds = [a.kind for a in self._store.setup().allowances if a.person == person and a.active]
        return {kind: self.state(person, kind, chores_left=chores_left) for kind in kinds}

    # --- what changes it ---------------------------------------------------

    def _day_of(self, day: str | None) -> str | None:
        """The day a report counts on: the one it names when that is today or
        up to `MOST_DAYS_BACK` before (a future one is today's), else None."""
        today = self._clock().date()
        if day is None:
            return today.isoformat()
        try:
            named = date.fromisoformat(day)
        except ValueError:
            return None
        if named >= today:
            return today.isoformat()
        if (today - named).days > MOST_DAYS_BACK:
            return None
        return named.isoformat()

    def use(self, person: str, kind: str, seconds: int, *, by: str = "",
            day: str | None = None) -> dict[str, Any]:
        """`seconds` of `kind` used by `person`, today or on the local `day` it
        names (time counted offline over midnight). A person with no allowance
        of the kind has nothing counted, and neither has a day long gone."""
        seconds = max(0, min(int(seconds), MOST_PER_REPORT))
        on = self._day_of(day)
        if on is None:
            log.info("allowance_use_too_old", person=person, kind=kind, day=day, seconds=seconds)
        elif seconds and self._store.setup().rule(person, kind) is not None:
            with self._lock:
                days = self._store.days()
                slot = self._slot(days, on, person, kind)
                slot["used"] = int(slot.get("used") or 0) + seconds
                self._store.save_days(days)
            log.debug("allowance_used", person=person, kind=kind, seconds=seconds, by=by)
            self._tell(person, kind)
        return self.state(person, kind)

    def grant(self, person: str, kind: str, minutes: int, *, source: Source, by: str,
              approved_by: str | None = None, ref: str | None = None,
              label: str = "") -> dict[str, Any]:
        """`minutes` more of `kind` for `person` today (fewer, for an adjustment
        below zero)."""
        if not minutes:
            raise AllowanceError("no_minutes", "Say how many minutes")
        with self._lock:
            now = self._clock()
            self._store.append(AllowanceEntry(
                id=secrets.token_hex(6), at=now.isoformat(timespec="seconds"),
                day=now.date().isoformat(), person=person, kind=kind, minutes=minutes,
                source=source, ref=ref, label=label, by=by, approved_by=approved_by))
        log.info("allowance_granted", person=person, kind=kind, minutes=minutes, source=source)
        self._tell(person, kind)
        return self.state(person, kind)

    def open_gate(self, person: str, kind: str, *, approver: str) -> dict[str, Any]:
        """A grown-up lets `kind` start today before the chores are done."""
        with self._lock:
            days = self._store.days()
            self._slot(days, self._clock().date().isoformat(), person, kind)["gate"] = approver
            self._store.save_days(days)
        self._tell(person, kind)
        return self.state(person, kind)

    def ledger(self, *, person: str | None = None, kind: str | None = None,
               limit: int = 100) -> list[dict[str, Any]]:
        picked = [e for e in self._store.ledger()
                  if (person is None or e.person == person) and (kind is None or e.kind == kind)]
        return [e.model_dump(mode="json") for e in reversed(picked[-limit:])]

    # --- who is told -------------------------------------------------------

    def on_change(self, listener: Listener) -> None:
        if listener not in self._listeners:
            self._listeners.append(listener)

    def chores_changed(self) -> None:
        """The chores service's word that somebody's chores moved: a gate of
        theirs may have opened, or shut again with a tick undone."""
        firsts = {a.person for a in self._store.setup().allowances if a.chores_first and a.active}
        for person in sorted(firsts):
            self._tell(person, None)

    def _tell(self, person: str, kind: str | None) -> None:
        for listener in list(self._listeners):
            try:
                listener(person, kind)
            except Exception as exc:  # noqa: BLE001 - one listener never stops the rest
                log.warning("allowance_listener_failed", error=str(exc))


def allowance_of(ctx) -> AllowanceService:
    """The one service per context, made on first use (as `chores_of` is)."""
    service = getattr(ctx, "_allowance", None)
    if service is None:
        service = AllowanceService(ctx)
        ctx._allowance = service  # noqa: SLF001
    return service


__all__ = ["KINDS", "AllowanceError", "AllowanceService", "allowance_of"]
