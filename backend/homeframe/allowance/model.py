"""The records: how many minutes of a kind a person gets, and what added more.

A day is the house's local date, as the chores' are (chores/model.py). Time
left today is the day's own minutes, plus what rewards, grown-ups and
adjustments added today, less the seconds used today. Nothing carries over:
points are what a child saves, and they turn into time on the day they are
spent (a reward that `grants` minutes, chores/model.py `Reward`).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from homeframe.chores.model import PERSON_REF_PATTERN

# A kind's name: "tv", later "console" and "internet". Free-form so a new kind
# needs no change here; KINDS is the list the admin offers.
KIND_PATTERN = r"^[a-z][a-z0-9_]{0,23}$"
#: The kinds Homeframe knows: TV (#344, the TV app), console (#341,
#: consoles/) and internet (#345, internet/: the router blocks a kid's devices).
KINDS: tuple[str, ...] = ("tv", "console", "internet")

#: Where added minutes came from: a reward bought with points, a grown-up's
#: PIN on the spot, or the admin's correction (which may take minutes away).
Source = Literal["reward", "override", "adjust"]

MAX_DAY_MINUTES = 24 * 60
#: A bedtime, "HH:MM" on the 24-hour clock (the house's local time).
BEDTIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"


class Allowance(BaseModel):
    """`person` gets `daily_minutes` of `kind` a day. With `chores_first`, none
    of it opens until their chores that are already due today are done (or a
    grown-up says so). `weekend_minutes`, when set, is Saturday's and Sunday's."""

    person: str = Field(pattern=PERSON_REF_PATTERN)
    kind: str = Field(pattern=KIND_PATTERN)
    daily_minutes: int = Field(default=60, ge=0, le=MAX_DAY_MINUTES)
    weekend_minutes: int | None = Field(default=None, ge=0, le=MAX_DAY_MINUTES)
    chores_first: bool = False
    # Bedtime (#367): from this local time on, the kind is over for the day
    # whatever minutes are left, with the same heads-up as running out. A
    # grown-up's minutes added in the heads-up before it, or after it, move it later.
    bedtime: str | None = Field(default=None, pattern=BEDTIME_PATTERN)
    # Until when bedtime lasts the next morning (#345): from midnight to this
    # local time the kind stays over, so the internet does not come back at
    # midnight. None: the new day's time opens at midnight, as before. Only
    # with a bedtime; the admin offers it for internet time.
    morning: str | None = Field(default=None, pattern=BEDTIME_PATTERN)
    # Paused: no limit at all, as if there were no record.
    active: bool = True

    @field_validator("bedtime", "morning", mode="before")
    @classmethod
    def _no_bedtime(cls, value: object) -> object:
        return None if value == "" else value

    @model_validator(mode="after")
    def _morning_needs_bedtime(self) -> Allowance:
        if not self.bedtime:
            self.morning = None
        return self

    def minutes_on(self, weekday: int) -> int:
        """The day's own minutes, 0 Monday … 6 Sunday."""
        if weekday >= 5 and self.weekend_minutes is not None:
            return self.weekend_minutes
        return self.daily_minutes


class AllowanceSetup(BaseModel):
    """Everything the admin writes, as one record."""

    allowances: list[Allowance] = Field(default_factory=list, max_length=200)
    # The heads-up comes this many minutes before the time is up.
    warn_minutes: int = Field(default=5, ge=1, le=30)

    @field_validator("allowances")
    @classmethod
    def _one_each(cls, value: list[Allowance]) -> list[Allowance]:
        keys = [(a.person, a.kind) for a in value]
        if len(set(keys)) != len(keys):
            raise ValueError("one allowance of each kind for each person")
        return value

    def rule(self, person: str, kind: str) -> Allowance | None:
        return next((a for a in self.allowances
                     if a.person == person and a.kind == kind and a.active), None)


class AllowanceEntry(BaseModel):
    """Minutes added to (or, an adjustment, taken from) one person's day of one
    kind. Never edited: the history explains every total."""

    id: str
    at: str
    day: str
    person: str = Field(pattern=PERSON_REF_PATTERN)
    kind: str = Field(pattern=KIND_PATTERN)
    minutes: int = Field(ge=-MAX_DAY_MINUTES, le=MAX_DAY_MINUTES)
    source: Source
    # The reward it was bought with, for `reward`.
    ref: str | None = None
    label: str = ""
    # Who did it: "tv:<id>", "panel:<id>", "user:<id>".
    by: str = ""
    # The grown-up who said yes (a user id): every override and adjustment.
    approved_by: str | None = None
