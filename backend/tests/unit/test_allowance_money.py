"""Allowance money (#346, chores/service.py): chores that pay a set amount,
a savings goal, recent earnings, and a payout of part or all of what is owed,
in cash or by a transfer. Bookkeeping only. The wallets of #136 behave as they
did while the feature is off. Made-up family; the clock is injected.
"""

from __future__ import annotations

from datetime import timedelta

import pytest

from homeframe.chores.model import Chore, ChoreSetup, Wallet
from homeframe.chores.service import Actor, ChoreError
from tests.unit import test_chores_rewards as base

# The made-up family of #136's tests, and its helpers.
house = base.house
next_day = base.next_day
person = base.person

WALL = Actor(by="panel:kitchen")
PARENT = Actor(by="user:alex", adult="alex")


def chore(id_: str, assignee: str = "local_robin", **kw) -> Chore:
    return Chore(id=id_, name=kw.pop("name", id_.title()), assignee=assignee, **kw)


@pytest.fixture
def money(house):
    """Robin has a wallet (a point is worth 10 cents, a $20 bike to save for),
    the dishes pay 50 cents and 2 points, and Allowance money is on."""
    house.service.money_on = lambda: True
    house.service.save_setup(ChoreSetup(chores=[
        chore("dishes", points=2, pays=50), chore("bins", points=1, pays=0),
        chore("lawn", "person_sam", pays=300)]))
    house.service.save_wallet(Wallet(person="local_robin", point_value=10,
                                     goal_name="  Bike ", goal_amount=2000), "local_robin")
    return house


def owed(house, person_id: str = "local_robin") -> int:
    return house.service.wallet_ledger()["owed"].get(person_id, 0)


def test_a_chore_that_pays_adds_its_amount_and_its_points(money) -> None:
    service = money.service
    view = service.today()
    assert view["money"] is True
    rows = {c["id"]: c for c in person(view, "local_robin")["chores"]}
    assert rows["dishes"]["pays"] == 50 and "pays" not in rows["bins"]
    # Sam's lawn pays, but Sam has no wallet: the row says nothing of money.
    assert "pays" not in person(view, "person_sam")["chores"][0]
    service.set_done("dishes", True, WALL)
    assert service.balances()["local_robin"] == 2
    assert owed(money) == 50
    line = service.wallet_ledger()["entries"][0]
    assert (line["kind"], line["amount"], line["note"], line["ref"], line["by"]) == (
        "chore", 50, "Dishes", "dishes", "panel:kitchen")
    # No wallet: nothing is written for Sam.
    service.set_done("lawn", True, WALL)
    assert owed(money, "person_sam") == 0


def test_taking_a_tick_back_takes_its_pay_back(money) -> None:
    service = money.service
    service.set_done("dishes", True, WALL)
    service.set_done("dishes", False, PARENT)
    assert owed(money) == 0
    lines = [(e["kind"], e["amount"]) for e in service.wallet_ledger()["entries"]]
    assert lines == [("chore", -50), ("chore", 50)]
    # Taken back, it is no recent earning either.
    wallet = service.wallets()["wallets"]["local_robin"]
    assert (wallet["recent"], wallet["week"]) == ([], 0)
    # Even if the switch went off in between, the pay goes with the tick.
    service.set_done("dishes", True, WALL)
    service.money_on = lambda: False
    service.set_done("dishes", False, WALL)
    assert owed(money) == 0


def test_the_money_is_whole_cents_and_never_a_float(money) -> None:
    with pytest.raises(ValueError):
        Chore(id="x", name="X", assignee="local_robin", pays=-1)
    with pytest.raises(ValueError):
        Chore(id="x", name="X", assignee="local_robin", pays=0.5)
    with pytest.raises(ValueError):
        Wallet(person="local_robin", goal_amount=12.5)
    money.service.set_done("dishes", True, WALL)
    wallet = money.service.wallets()["wallets"]["local_robin"]
    assert all(isinstance(v, int) for v in (wallet["balance"], wallet["week"],
                                            wallet["goal"]["have"], wallet["goal"]["amount"]))


def test_the_wallet_says_its_goal_and_recent_earnings(money) -> None:
    service = money.service
    service.adjust("local_robin", 30, "Start", "alex")
    service.wallet_convert("local_robin", 30, "alex")  # $3.00
    service.set_done("dishes", True, WALL)  # $0.50
    service.wallet_adjust("local_robin", -25, "Lost a library book", "alex")
    wallet = service.wallets()["wallets"]["local_robin"]
    assert wallet["balance"] == 325
    assert wallet["goal"] == {"name": "Bike", "amount": 2000, "have": 325, "reached": False}
    # Newest first; a parent's correction is not an earning.
    assert [(r["kind"], r["amount"]) for r in wallet["recent"]] == [("chore", 50), ("earned", 300)]
    assert wallet["recent"][0]["name"] == "Dishes" and wallet["recent"][1]["points"] == 30
    assert wallet["week"] == 350
    # Eight days on, the week's earnings are gone but the recent lines stay.
    next_day(money, 8)
    wallet = service.wallets()["wallets"]["local_robin"]
    assert wallet["week"] == 0 and len(wallet["recent"]) == 2
    service.wallet_adjust("local_robin", 2000, "Birthday", "alex")
    assert service.wallets()["wallets"]["local_robin"]["goal"]["reached"] is True
    assert service.wallets()["wallets"]["local_robin"]["goal"]["have"] == 2000


def test_a_payout_can_be_part_of_what_is_owed_in_cash_or_a_transfer(money) -> None:
    service = money.service
    service.wallet_adjust("local_robin", 1000, "Start", "alex")
    with pytest.raises(ChoreError) as refused:
        service.wallet_payout("local_robin", "", "alex", amount=1001)
    assert refused.value.code == "more_than_owed"
    with pytest.raises(ChoreError) as refused:
        service.wallet_payout("local_robin", "", "alex", amount=0)
    assert refused.value.code == "no_amount"
    part = service.wallet_payout("local_robin", "", "alex", amount=400, method="transfer",
                                 by="panel:kitchen")
    assert (part.amount, part.method, part.by, part.approved_by, part.note) == (
        -400, "transfer", "panel:kitchen", "alex", "Paid out")
    assert owed(money) == 600
    rest = service.wallet_payout("local_robin", "Pocket money", "alex")
    assert (rest.amount, rest.method, rest.by, rest.approved_by) == (
        -600, "cash", "user:alex", None)
    assert owed(money) == 0
    # History kept: every line is still there.
    assert [e["kind"] for e in service.wallet_ledger()["entries"]] == ["payout", "payout", "adjust"]


def test_with_the_feature_off_the_wallets_are_as_they_were(money) -> None:
    service = money.service
    service.money_on = lambda: False
    view = service.today()
    assert "money" not in view and view["wallets"] is True
    assert "pays" not in person(view, "local_robin")["chores"][0]
    service.set_done("dishes", True, WALL)
    assert owed(money) == 0 and service.balances()["local_robin"] == 2
    assert service.wallets()["wallets"]["local_robin"] == {"balance": 0, "point_value": 10}


def test_the_switch_is_off_until_somebody_turns_it_on(house) -> None:
    # The real switch: no record of the features yet, and an opt-in feature is off.
    assert house.service.money_on() is False


def test_the_week_counts_seven_days_back(money) -> None:
    service = money.service
    service.set_done("dishes", True, WALL)
    money.clock.at += timedelta(days=6, hours=23)
    assert service.wallets()["wallets"]["local_robin"]["week"] == 50
    money.clock.at += timedelta(hours=2)
    assert service.wallets()["wallets"]["local_robin"]["week"] == 0
