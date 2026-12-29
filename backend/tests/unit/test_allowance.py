"""The shared allowance ledger (#344, allowance/): daily minutes of a kind,
time used, rewards that add minutes, "chores first" and a grown-up's word.
A made-up family: Alex (a grown-up), Robin (a kid profile). The clock is
injected; nothing waits.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest

from homeframe.allowance.model import Allowance, AllowanceSetup
from homeframe.allowance.service import AllowanceError, AllowanceService
from homeframe.chores.model import Chore, ChoreSetup, Reward, RewardGrant, Routine, Window
from homeframe.chores.service import ChoreError, ChoreService
from homeframe.models.person import Person
from homeframe.storage.json_store import JsonStore
from homeframe.storage.people import PeopleStore

ROBIN = "local_robin"


class Clock:
    def __init__(self, at: datetime) -> None:
        self.at = at

    def __call__(self) -> datetime:
        return self.at


class FakeStates:
    subscribed_entities: list[str] = []

    def get(self, entity_id: str):
        return None

    def get_many(self, ids):
        return {}


@pytest.fixture
def house(tmp_path: Path):
    store = JsonStore(tmp_path / "store")
    people = PeopleStore(store, tmp_path / "people")
    people.save(Person(id=ROBIN, entity_id="", display_name="Robin", kid=True))
    ctx = SimpleNamespace(
        store=store, people=people,
        registry=SimpleNamespace(snapshot=SimpleNamespace(entities={
            "person.alex": SimpleNamespace(domain="person", disabled=False, name="Alex")})),
        states=FakeStates(), ha=SimpleNamespace(is_connected=False), mqtt=None,
    )
    # Wednesday 4 November 2026, 16:00.
    clock = Clock(datetime(2026, 11, 4, 16, 0).astimezone())
    chores = ChoreService(ctx, clock=clock)
    chores._fire = lambda event, data: None  # noqa: SLF001
    ledger = AllowanceService(ctx, clock=clock)
    ctx._chores, ctx._allowance = chores, ledger  # noqa: SLF001
    told: list[tuple[str, str | None]] = []
    ledger.on_change(lambda person, kind: told.append((person, kind)))
    return SimpleNamespace(ctx=ctx, chores=chores, ledger=ledger, clock=clock, told=told)


def tv(minutes: int = 60, **kw) -> Allowance:
    return Allowance(person=ROBIN, kind="tv", daily_minutes=minutes, **kw)


# --- the day --------------------------------------------------------------------


def test_nobody_is_limited_until_a_parent_says_so(house) -> None:
    state = house.ledger.state(ROBIN, "tv")
    assert state == {"person": ROBIN, "kind": "tv", "limited": False, "open": True}
    # Time used by somebody with no limit is not counted anywhere.
    house.ledger.use(ROBIN, "tv", 600)
    assert house.ledger.store.days() == {}


def test_time_used_counts_down_and_closes_at_zero(house) -> None:
    house.ledger.save_rule(tv(30))
    state = house.ledger.use(ROBIN, "tv", 25 * 60 + 1)
    assert (state["used"], state["left_s"], state["left"], state["open"]) == (25, 299, 5, True)
    state = house.ledger.use(ROBIN, "tv", 600)
    assert (state["left_s"], state["left"], state["open"]) == (0, 0, False)
    # Over is recorded as it was (a TV that was offline), and still nothing left.
    assert state["used_s"] == 35 * 60 + 1


def test_a_new_day_starts_with_the_days_own_minutes_and_weekends_differ(house) -> None:
    house.ledger.save_rule(tv(30, weekend_minutes=90))
    house.ledger.use(ROBIN, "tv", 30 * 60)
    house.ledger.grant(ROBIN, "tv", 15, source="override", by="tv:den", approved_by="alex")
    assert house.ledger.state(ROBIN, "tv")["left"] == 15
    house.clock.at += timedelta(days=1)  # Thursday
    state = house.ledger.state(ROBIN, "tv")
    assert (state["allowed"], state["used_s"], state["extra"]) == (30, 0, 0)
    house.clock.at += timedelta(days=2)  # Saturday
    assert house.ledger.state(ROBIN, "tv")["allowed"] == 90


def test_one_report_never_says_more_than_an_hour(house) -> None:
    house.ledger.save_rule(tv(600))
    assert house.ledger.use(ROBIN, "tv", 10_000)["used_s"] == 3600
    assert house.ledger.use(ROBIN, "tv", -50)["used_s"] == 3600


def test_kinds_are_kept_apart(house) -> None:
    house.ledger.save_rule(tv(30))
    house.ledger.save_rule(Allowance(person=ROBIN, kind="console", daily_minutes=45))
    house.ledger.use(ROBIN, "console", 45 * 60)
    assert house.ledger.state(ROBIN, "tv")["open"] is True
    assert house.ledger.state(ROBIN, "console")["open"] is False
    assert set(house.ledger.summary(ROBIN)) == {"tv", "console"}
    assert house.ledger.people_of("console") == [ROBIN]


def test_a_paused_allowance_is_no_limit_and_one_of_each_kind(house) -> None:
    house.ledger.save_rule(tv(30, active=False))
    assert house.ledger.state(ROBIN, "tv")["limited"] is False
    with pytest.raises(ValueError):
        AllowanceSetup(allowances=[tv(30), tv(40)])
    # Saving again replaces it.
    house.ledger.save_rule(tv(40))
    assert [a.daily_minutes for a in house.ledger.setup().allowances] == [40]
    assert house.ledger.remove_rule(ROBIN, "tv") is True
    assert house.ledger.remove_rule(ROBIN, "tv") is False


def test_listeners_hear_each_change(house) -> None:
    house.ledger.save_rule(tv(30))
    house.ledger.use(ROBIN, "tv", 60)
    house.ledger.grant(ROBIN, "tv", 10, source="adjust", by="user:alex", approved_by="alex")
    assert house.told == [(ROBIN, "tv")] * 3


def test_an_adjustment_can_take_time_away_but_never_below_nothing(house) -> None:
    house.ledger.save_rule(tv(30))
    state = house.ledger.grant(ROBIN, "tv", -45, source="adjust", by="user:alex",
                               approved_by="alex", label="Bedtime was late")
    assert (state["allowed"], state["left_s"]) == (0, 0)
    with pytest.raises(AllowanceError):
        house.ledger.grant(ROBIN, "tv", 0, source="adjust", by="user:alex")
    entry = house.ledger.ledger(person=ROBIN)[0]
    assert (entry["minutes"], entry["label"], entry["approved_by"]) == (
        -45, "Bedtime was late", "alex")


# --- rewards --------------------------------------------------------------------


def test_a_reward_that_grants_minutes_adds_them_today(house) -> None:
    house.ledger.save_rule(tv(30))
    film = Reward(id="tv30", name="30 minutes of TV", cost=5,
                  grants=RewardGrant(kind="tv", minutes=30))
    house.chores.save_setup(ChoreSetup(chores=[
        Chore(id="dishes", name="Dishes", assignee=ROBIN, points=5)], rewards=[film]))
    from homeframe.chores.service import Actor

    house.chores.set_done("dishes", True, Actor(by="panel:kitchen"))
    view = house.chores.redeem("tv30", ROBIN, "alex", "panel:kitchen")
    state = house.ledger.state(ROBIN, "tv")
    assert (state["earned"], state["allowed"]) == (30, 60)
    robin = next(p for p in view["people"] if p["id"] == ROBIN)
    assert robin["points"] == 0
    assert robin["allowances"]["tv"] == {"allowed": 60, "used": 0, "left": 60, "open": True,
                                         "gate_open": True, "chores_first": False}
    entry = house.ledger.ledger(person=ROBIN, kind="tv")[0]
    assert (entry["source"], entry["ref"], entry["approved_by"]) == ("reward", "tv30", "alex")


def test_a_reward_without_enough_points_grants_nothing(house) -> None:
    house.ledger.save_rule(tv(30))
    house.chores.save_setup(ChoreSetup(rewards=[Reward(
        id="tv30", name="TV", cost=5, grants=RewardGrant(kind="tv", minutes=30))]))
    with pytest.raises(ChoreError):
        house.chores.redeem("tv30", ROBIN, "alex", "panel:kitchen")
    assert house.ledger.state(ROBIN, "tv")["earned"] == 0


def test_a_chart_without_allowances_says_nothing_of_them(house) -> None:
    house.chores.save_setup(ChoreSetup(chores=[Chore(id="dishes", name="Dishes", assignee=ROBIN)]))
    robin = next(p for p in house.chores.today()["people"] if p["id"] == ROBIN)
    assert "allowances" not in robin


# --- chores first ---------------------------------------------------------------


def test_chores_first_keeps_the_time_shut_until_whats_due_is_done(house) -> None:
    from homeframe.chores.service import Actor

    house.ledger.save_rule(tv(60, chores_first=True))
    house.chores.save_setup(ChoreSetup(
        chores=[Chore(id="dishes", name="Dishes", assignee=ROBIN),
                # Not open until the evening: it does not keep the TV off now.
                Chore(id="bins", name="Bins", assignee=ROBIN, window=Window(start="19:00"))],
        routines=[Routine(id="homework", name="Homework", person=ROBIN, steps=["Maths"])]))
    state = house.ledger.state(ROBIN, "tv")
    assert (state["gate_open"], state["open"], state["chores_left"]) == (False, False, 2)
    house.told.clear()
    house.chores.set_done("dishes", True, Actor(by="panel:kitchen"))
    # The chores service tells the ledger, and the ledger its listeners.
    assert (ROBIN, None) in house.told
    house.chores.set_step("homework", 0, True, Actor(by="panel:kitchen"))
    state = house.ledger.state(ROBIN, "tv")
    assert (state["gate_open"], state["open"], state["chores_left"]) == (True, True, 0)
    # The evening's chore opens at 19:00 and shuts the gate again until done.
    house.clock.at = house.clock.at.replace(hour=19, minute=5)
    assert house.ledger.state(ROBIN, "tv")["gate_open"] is False


def test_a_grown_up_opens_the_gate_for_today_only(house) -> None:
    house.ledger.save_rule(tv(60, chores_first=True))
    house.chores.save_setup(ChoreSetup(chores=[Chore(id="dishes", name="Dishes", assignee=ROBIN)]))
    state = house.ledger.open_gate(ROBIN, "tv", approver="alex")
    assert (state["gate_open"], state["gate_by"], state["open"]) == (True, "alex", True)
    house.clock.at += timedelta(days=1)
    assert house.ledger.state(ROBIN, "tv")["gate_open"] is False


def test_nothing_to_do_is_an_open_gate(house) -> None:
    house.ledger.save_rule(tv(60, chores_first=True))
    assert house.ledger.state(ROBIN, "tv")["gate_open"] is True


# --- bedtime (#367) -----------------------------------------------------------------


def test_bedtime_ends_the_day_whatever_is_left(house) -> None:
    house.ledger.save_rule(tv(120, bedtime="16:30"))
    state = house.ledger.state(ROBIN, "tv")
    # Two hours a day, but bedtime is half an hour away: that is what is left.
    assert (state["left_s"], state["left"], state["open"]) == (1800, 30, True)
    assert (state["bedtime"], state["bedtime_up"]) == ("16:30", False)
    assert state["ends_at"].startswith("2026-11-04T16:30")
    house.clock.at = house.clock.at.replace(minute=30)
    state = house.ledger.state(ROBIN, "tv")
    assert (state["left_s"], state["open"], state["bedtime_up"]) == (0, False, True)
    # A new day starts open again.
    house.clock.at += timedelta(hours=10)
    assert house.ledger.state(ROBIN, "tv")["open"] is True


def test_a_grown_ups_minutes_after_bedtime_run_past_it(house) -> None:
    house.ledger.save_rule(tv(120, bedtime="16:30"))
    # Before the heads-up, more minutes add to the day; bedtime still ends it.
    house.ledger.grant(ROBIN, "tv", 15, source="override", by="panel:hall", approved_by="alex")
    assert house.ledger.state(ROBIN, "tv")["left_s"] == 1800
    # In the heads-up (5 min before), or after bedtime, they move bedtime later.
    house.clock.at = house.clock.at.replace(minute=27)
    house.ledger.grant(ROBIN, "tv", 15, source="override", by="panel:hall", approved_by="alex")
    state = house.ledger.state(ROBIN, "tv")
    assert state["ends_at"].startswith("2026-11-04T16:45")
    assert state["left_s"] == 18 * 60
    house.clock.at = house.clock.at.replace(minute=50)
    assert house.ledger.state(ROBIN, "tv")["bedtime_up"] is True
    house.ledger.grant(ROBIN, "tv", 10, source="override", by="tv:den", approved_by="alex")
    state = house.ledger.state(ROBIN, "tv")
    assert (state["left_s"], state["open"]) == (600, True)
    # A reward spent after bedtime doesn't: only a grown-up's word does.
    house.clock.at = house.clock.at.replace(hour=17, minute=10)
    house.ledger.grant(ROBIN, "tv", 20, source="reward", by="panel:hall", ref="r")
    assert house.ledger.state(ROBIN, "tv")["open"] is False


def test_no_bedtime_is_empty(house) -> None:
    assert tv(bedtime="").bedtime is None
    for bad in ("24:00", "7pm", "7:5"):
        with pytest.raises(ValueError):
            tv(bedtime=bad)
    house.ledger.save_rule(tv(60))
    assert "bedtime" not in house.ledger.state(ROBIN, "tv")
