"""Chores made by sensors (#352, chores/sensed.py and chores/service.py): a rule
makes its chore while the sensor says something needs doing, once that has held
for the rule's hold, and the chore clears itself once the sensor has been back
to normal as long, past its margin. Off by default: with the feature off no
chore is made, none is shown and no sensor is held. A made-up family: Sam (a
kid, in Home Assistant) and Robin (a kid profile).
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest

from homeframe.chores import sensed
from homeframe.chores.model import ANYONE, Chore, ChoreSetup, SensorRule, Trigger
from homeframe.chores.publish import EVENT_CLEARED, EVENT_OPENED
from homeframe.chores.service import Actor, ChoreService
from homeframe.features import gates
from homeframe.models.person import Person
from homeframe.storage.json_store import JsonStore
from homeframe.storage.people import PeopleStore

WALL = Actor(by="panel:kitchen")
FERN = "sensor.fern_moisture"
FILTER = "sensor.purifier"
DISHWASHER = "sensor.dishwasher_status"


class Clock:
    def __init__(self, at: datetime) -> None:
        self.at = at

    def __call__(self) -> datetime:
        return self.at


class FakeStates:
    """Home Assistant's states, and which of them are held."""

    def __init__(self) -> None:
        self.values: dict[str, dict] = {}
        self.held: set[str] = set()

    def set(self, entity_id: str, state, **attributes) -> dict:
        self.values[entity_id] = {"state": str(state), "attributes": attributes}
        return self.values[entity_id]

    def get(self, entity_id: str):
        return self.values.get(entity_id)

    async def acquire(self, ids) -> None:
        self.held |= set(ids)

    async def release(self, ids) -> None:
        self.held -= set(ids)


def entity(entity_id: str, name: str, **more):
    fields = {"domain": entity_id.split(".")[0], "disabled": False, "name": name,
              "device_class": None, "unit_of_measurement": None, "area_name": ""}
    fields.update(more)
    return SimpleNamespace(**fields)


@pytest.fixture
def switch(monkeypatch):
    """The `sensor_chores` switch, off until a test turns it on."""
    state = {"on": False}
    real = gates.feature_on

    def feature_on(ctx, feature_id):
        if feature_id == sensed.FEATURE:
            return state["on"]
        return real(ctx, feature_id)

    monkeypatch.setattr(gates, "feature_on", feature_on)
    return state


@pytest.fixture
def home(tmp_path: Path, switch):
    store = JsonStore(tmp_path / "store")
    people = PeopleStore(store, tmp_path / "people")
    people.save(Person(id="person_sam", entity_id="person.sam", kid=True))
    people.save(Person(id="local_robin", entity_id="", display_name="Robin", kid=True))
    entities = {
        "person.sam": entity("person.sam", "Sam"),
        FERN: entity(FERN, "Fern moisture", device_class="moisture", unit_of_measurement="%"),
        DISHWASHER: entity(DISHWASHER, "Dishwasher"),
    }
    ctx = SimpleNamespace(
        store=store, people=people,
        registry=SimpleNamespace(snapshot=SimpleNamespace(entities=entities)),
        states=FakeStates(), ha=SimpleNamespace(is_connected=False), mqtt=None,
    )
    # Wednesday 4 November 2026, 10:00.
    clock = Clock(datetime(2026, 11, 4, 10, 0).astimezone())
    service = ChoreService(ctx, clock=clock)
    fired: list[tuple[str, dict]] = []
    service._fire = lambda event, data: fired.append((event, data))  # noqa: SLF001
    switch["on"] = True
    return SimpleNamespace(ctx=ctx, service=service, clock=clock, fired=fired,
                           states=ctx.states, switch=switch, entities=entities)


def fern(**rule) -> Chore:
    fields = {"entity_id": FERN, "op": "below", "value": 20, "margin": 5,
              "hold_minutes": 10, "preset": "plant"}
    fields.update(rule)
    return Chore(id="water-fern", name="Water the fern", assignee="person_sam", points=1,
                 sensor_rule=SensorRule(**fields))


def names(view: dict, person_id: str) -> list[str]:
    person = next(p for p in view["people"] if p["id"] == person_id)
    return [c["id"] for c in person["chores"]]


def look(home, entity_id: str, state, **attributes) -> dict:
    return home.service.note_rules({entity_id: home.states.set(entity_id, state, **attributes)})


def later(home, minutes: int) -> None:
    home.clock.at += timedelta(minutes=minutes)


# --- the rule ---------------------------------------------------------------------


def test_a_rule_needs_its_number_or_its_states() -> None:
    with pytest.raises(ValueError, match="number"):
        SensorRule(entity_id=FERN, op="below")
    with pytest.raises(ValueError, match="states"):
        SensorRule(entity_id=DISHWASHER, op="state")
    with pytest.raises(ValueError, match="unavailable"):
        SensorRule(entity_id=DISHWASHER, op="state", states=["unavailable"])
    rule = SensorRule(entity_id=DISHWASHER, op="state", states=[" Clean ", "clean"], value=3,
                      margin=2)
    assert (rule.states, rule.value, rule.margin) == (["clean"], None, 0)
    with pytest.raises(ValueError, match="not both"):
        Chore(id="x", name="X", assignee="person_sam",
              trigger=Trigger(entity_id=DISHWASHER, to=["clean"]),
              sensor_rule=SensorRule(entity_id=DISHWASHER, op="state", states=["clean"]))


def test_a_reading_comes_from_the_state_or_an_attribute() -> None:
    below = SensorRule(entity_id=FERN, op="below", value=20)
    assert sensed.reading(below, {"state": "14.5"}) == 14.5
    assert sensed.reading(below, {"state": "14,5"}) == 14.5
    for silent in ("unavailable", "unknown", "", "dry"):
        assert sensed.reading(below, {"state": silent}) is None
    assert sensed.reading(below, None) is None
    life = SensorRule(entity_id=FILTER, attribute="filter_life", op="below", value=10)
    assert sensed.reading(life, {"state": "on", "attributes": {"filter_life": 7}}) == 7.0
    assert sensed.reading(life, {"state": "on", "attributes": {}}) is None
    state = SensorRule(entity_id=DISHWASHER, op="state", states=["clean"])
    assert sensed.reading(state, {"state": "Clean"}) == "clean"
    assert sensed.reading(state, {"state": "unavailable"}) is None


def test_the_margin_keeps_a_wobbling_number_from_flapping() -> None:
    rule = SensorRule(entity_id=FERN, op="below", value=20, margin=5)
    assert sensed.needs_doing(rule, 19, was=False)
    assert not sensed.needs_doing(rule, 20, was=False)
    # Once dry, it is watered only past 25.
    assert sensed.needs_doing(rule, 24, was=True)
    assert not sensed.needs_doing(rule, 26, was=True)
    above = SensorRule(entity_id="sensor.litter_count", op="above", value=8)
    assert sensed.needs_doing(above, 9, was=False)
    assert not sensed.needs_doing(above, 8, was=False)
    assert sensed.needs_doing(above, 8, was=True)
    assert not sensed.needs_doing(above, 7, was=True)
    equals = SensorRule(entity_id="sensor.bin", op="equals", value=1)
    assert sensed.needs_doing(equals, 1.0, was=False)
    assert not sensed.needs_doing(equals, 2, was=True)


# --- the chore it makes ------------------------------------------------------------


def test_a_dry_plant_makes_one_chore_after_the_hold_and_it_clears_once_watered(home) -> None:
    service = home.service
    service.save_setup(ChoreSetup(chores=[fern()]))
    assert names(service.today(), "person_sam") == []

    # Dry, but not for long enough yet.
    assert look(home, FERN, 30) == {"opened": [], "cleared": []}
    assert look(home, FERN, 15)["opened"] == []
    later(home, 9)
    assert look(home, FERN, 15)["opened"] == []
    later(home, 1)
    assert look(home, FERN, 14)["opened"] == ["water-fern"]
    row = next(p for p in service.today()["people"] if p["id"] == "person_sam")["chores"][0]
    assert (row["id"], row["state"], row["sensor"]) == ("water-fern", "open", True)
    assert home.fired[-1][0] == EVENT_OPENED
    assert home.fired[-1][1]["entity_id"] == FERN

    # Still dry: no second one. A blip changes nothing.
    later(home, 30)
    assert look(home, FERN, 12)["opened"] == []
    assert look(home, FERN, "unavailable") == {"opened": [], "cleared": []}

    # Watered, but under the margin: still dry.
    later(home, 30)
    assert look(home, FERN, 23) == {"opened": [], "cleared": []}
    # Past it, but only just: the hold counts from here.
    assert look(home, FERN, 40) == {"opened": [], "cleared": []}
    later(home, 10)
    assert look(home, FERN, 41) == {"opened": [], "cleared": ["water-fern"]}
    view = service.today()
    assert names(view, "person_sam") == []
    assert next(p for p in view["people"] if p["id"] == "person_sam")["points"] == 0
    assert home.fired[-1] == (EVENT_CLEARED, {"chore_id": "water-fern", "chore": "Water the fern",
                                              "entity_id": FERN})


def test_ticked_while_still_dry_it_is_not_made_again_until_normal_has_held(home) -> None:
    service = home.service
    service.save_setup(ChoreSetup(chores=[fern(hold_minutes=0)]))
    assert look(home, FERN, 10)["opened"] == ["water-fern"]
    view = service.set_done("water-fern", True, WALL)
    assert next(p for p in view["people"] if p["id"] == "person_sam")["points"] == 1
    # The soil takes a while to read wet: no new chore meanwhile.
    later(home, 60)
    assert look(home, FERN, 12)["opened"] == []
    # Wet, then dry again: a new one.
    assert look(home, FERN, 50)["cleared"] == []
    later(home, 60)
    assert look(home, FERN, 10)["opened"] == ["water-fern"]


def test_a_wobble_shorter_than_the_hold_makes_nothing(home) -> None:
    home.service.save_setup(ChoreSetup(chores=[fern()]))
    look(home, FERN, 30)
    for _ in range(6):
        assert look(home, FERN, 19)["opened"] == []
        later(home, 5)
        assert look(home, FERN, 30)["opened"] == []
        later(home, 5)
    assert names(home.service.today(), "person_sam") == []


def test_the_dishwasher_clears_when_it_stops_saying_clean_and_up_for_grabs_pays_the_doer(home):
    service = home.service
    rule = SensorRule(entity_id=DISHWASHER, op="state", states=["clean"], hold_minutes=0,
                      preset="dishwasher")
    service.save_setup(ChoreSetup(chores=[Chore(id="empty-dishwasher", name="Empty it",
                                                assignee=ANYONE, points=2, sensor_rule=rule)]))
    assert look(home, DISHWASHER, "Clean")["opened"] == ["empty-dishwasher"]
    view = service.claim("empty-dishwasher", "local_robin", WALL)
    assert next(p for p in view["people"] if p["id"] == "local_robin")["points"] == 2
    assert look(home, DISHWASHER, "off")["cleared"] == []
    assert look(home, DISHWASHER, "clean")["opened"] == ["empty-dishwasher"]
    assert look(home, DISHWASHER, "running")["cleared"] == ["empty-dishwasher"]


def test_off_by_default_nothing_is_made_shown_or_held(home) -> None:
    service, states = home.service, home.states
    home.switch["on"] = False
    service.save_setup(ChoreSetup(chores=[fern(hold_minutes=0)]))
    states.set(FERN, 5)
    asyncio.run(service.follow())
    assert FERN not in states.held
    assert look(home, FERN, 5) == {"opened": [], "cleared": []}
    assert names(service.today(), "person_sam") == []

    # On: held, and made.
    home.switch["on"] = True
    asyncio.run(service.follow())
    assert FERN in states.held
    assert names(service.today(), "person_sam") == ["water-fern"]

    # Off again: let go, and its chore waits unseen.
    home.switch["on"] = False
    asyncio.run(service.follow())
    assert FERN not in states.held
    assert names(service.today(), "person_sam") == []
    home.switch["on"] = True
    assert names(service.today(), "person_sam") == ["water-fern"]


def test_the_tick_counts_the_hold_down_without_a_state_change(home) -> None:
    service, states = home.service, home.states
    service.save_setup(ChoreSetup(chores=[fern()]))
    states.set(FERN, 5)
    asyncio.run(service.follow())
    assert names(service.today(), "person_sam") == []
    later(home, 10)
    asyncio.run(service.follow())
    assert names(service.today(), "person_sam") == ["water-fern"]


def test_a_changed_or_removed_rule_starts_afresh(home) -> None:
    service = home.service
    service.save_setup(ChoreSetup(chores=[fern(hold_minutes=0)]))
    look(home, FERN, 10)
    assert names(service.today(), "person_sam") == ["water-fern"]
    # A new line: looked at afresh, and the open chore stays (it is still dry).
    service.save_setup(ChoreSetup(chores=[fern(value=15, hold_minutes=0)]))
    assert "water-fern" not in service.store.days()["sensing"]
    assert names(service.today(), "person_sam") == ["water-fern"]
    # The rule taken off: nothing of it stays open.
    service.save_setup(ChoreSetup(chores=[Chore(id="water-fern", name="Water the fern",
                                                assignee="person_sam",
                                                schedule={"kind": "weekly", "days": [5]})]))
    assert names(service.today(), "person_sam") == []
    assert "water-fern" not in service.store.days()["open"]


def test_a_rule_on_an_attribute_and_the_status_the_admin_shows(home) -> None:
    service = home.service
    service.save_setup(ChoreSetup(chores=[Chore(
        id="filter", name="Change the filter", assignee="person_sam",
        sensor_rule=SensorRule(entity_id=FILTER, attribute="filter_life", op="below", value=10,
                               hold_minutes=0))]))
    look(home, FILTER, "on", filter_life=4, unit_of_measurement="%")
    status = service.rule_status()["filter"]
    assert (status["value"], status["needs"], status["open"], status["unit"]) == (
        4.0, True, True, "%")


# --- presets ---------------------------------------------------------------------


def test_presets_come_from_the_houses_own_entities(home) -> None:
    home.entities.update({
        "sensor.litter_robot_waste_drawer": entity(
            "sensor.litter_robot_waste_drawer", "Litter-Robot Waste drawer",
            unit_of_measurement="%"),
        "sensor.litter_robot_status": entity("sensor.litter_robot_status", "Litter-Robot Status"),
        "sensor.litter_robot_last_seen": entity(
            "sensor.litter_robot_last_seen", "Litter-Robot Last seen", device_class="timestamp"),
        "sensor.litter_robot_litter_level": entity(
            "sensor.litter_robot_litter_level", "Litter-Robot Litter level",
            unit_of_measurement="%"),
        "sensor.litter_robot_total_cycles": entity(
            "sensor.litter_robot_total_cycles", "Litter-Robot Total cycles"),
        "sensor.fridge_water_filter_remaining": entity(
            "sensor.fridge_water_filter_remaining", "Fridge water filter remaining",
            unit_of_measurement="%"),
        "sensor.fern_battery": entity("sensor.fern_battery", "Fern battery",
                                      device_class="battery", unit_of_measurement="%"),
        "sensor.living_room_humidity": entity("sensor.living_room_humidity", "Humidity",
                                              device_class="humidity", unit_of_measurement="%"),
    })
    states = {
        "sensor.litter_robot_status": {"state": "ready", "attributes": {
            "options": ["ready", "drawer_full", "cat_detected"]}},
        "sensor.litter_robot_total_cycles": {"state": "412", "attributes": {}},
        DISHWASHER: {"state": "running", "attributes": {"options": ["running", "clean", "off"]}},
    }
    found = sensed.suggest(home.ctx, states)
    by_entity = {s["entity_id"]: s for s in found}
    assert [s["kind"] for s in found] == ["plant", "litter", "litter", "filter", "dishwasher"]
    assert by_entity[FERN]["rule"] == {"entity_id": FERN, "preset": "plant", "op": "below",
                                       "value": 20.0, "margin": 5.0, "hold_minutes": 30,
                                       "due_minutes": 720}
    drawer = by_entity["sensor.litter_robot_waste_drawer"]["rule"]
    assert (drawer["op"], drawer["value"], drawer["margin"]) == ("above", 80.0, 10.0)
    assert by_entity["sensor.litter_robot_status"]["rule"]["states"] == ["drawer_full"]
    assert by_entity["sensor.fridge_water_filter_remaining"]["rule"]["value"] == 10.0
    assert by_entity[DISHWASHER]["rule"]["states"] == ["clean"]
    # Each makes a valid rule.
    for preset in found:
        SensorRule(**preset["rule"])
    # One a rule already reads is not offered again.
    assert FERN not in {s["entity_id"] for s in sensed.suggest(home.ctx, states, taken={FERN})}


# --- follow-ups (#352) ---------------------------------------------------------------


def test_off_the_admin_still_reads_the_sensor_once_without_holding_it(home) -> None:
    service, states = home.service, home.states
    home.switch["on"] = False
    service.save_setup(ChoreSetup(chores=[fern()]))
    states.set(FERN, 14, unit_of_measurement="%")
    taken: list[set[str]] = []
    acquire = states.acquire

    async def watched(ids) -> None:
        taken.append(set(ids))
        await acquire(ids)

    states.acquire = watched
    status = asyncio.run(service.rule_status_now())["water-fern"]
    assert (status["value"], status["unit"], status["needs"]) == (14.0, "%", True)
    # Held for that one read, then let go; and nothing was made.
    assert taken == [{FERN}]
    assert FERN not in states.held
    assert service.store.days()["open"] == {}
    # On, it is read from what is held, with no extra acquire.
    home.switch["on"] = True
    asyncio.run(service.follow())
    taken.clear()
    assert asyncio.run(service.rule_status_now())["water-fern"]["value"] == 14.0
    assert taken == []


def test_a_rule_chore_takes_turns_like_any_other(home) -> None:
    service = home.service
    chore = fern(hold_minutes=0).model_copy(update={
        "rotation": ["person_sam", "local_robin"], "rotate": "done"})
    service.save_setup(ChoreSetup(chores=[Chore.model_validate(chore.model_dump())]))
    # Sam's turn first; ticked, so the next one is Robin's.
    assert look(home, FERN, 10)["opened"] == ["water-fern"]
    assert names(service.today(), "person_sam") == ["water-fern"]
    assert names(service.today(), "local_robin") == []
    service.set_done("water-fern", True, WALL)
    look(home, FERN, 40)
    later(home, 60)
    assert look(home, FERN, 10)["opened"] == ["water-fern"]
    assert names(service.today(), "local_robin") == ["water-fern"]
    # Robin's clears itself (somebody watered it without a tick): Sam's next.
    assert look(home, FERN, 40)["cleared"] == ["water-fern"]
    later(home, 60)
    assert look(home, FERN, 10)["opened"] == ["water-fern"]
    view = service.today()
    assert "water-fern" in names(view, "person_sam")
    assert names(view, "local_robin") == []


def test_a_chore_the_sensor_cleared_is_in_its_history_with_no_points(home) -> None:
    service = home.service
    service.save_setup(ChoreSetup(chores=[fern(hold_minutes=0)]))
    look(home, FERN, 10)
    assert look(home, FERN, 40)["cleared"] == ["water-fern"]
    lines = service.history(chore="water-fern")
    assert len(lines) == 1
    line = lines[0]
    assert (line["cleared"], line["person"], line["by"], line["name"]) == (
        "sensor", "", "sensor", "Water the fern")
    # Nobody's: not in a person's history, and nobody got points.
    assert service.history(person="person_sam") == []
    assert next(p for p in service.today()["people"] if p["id"] == "person_sam")["points"] == 0


def test_a_preset_says_its_device_and_area_for_the_admin_to_name_it(home) -> None:
    home.entities[FERN] = entity(FERN, "Fern Soil moisture", device_class="moisture",
                                 unit_of_measurement="%", device_name="Fern",
                                 area_name="Living room")
    preset = next(s for s in sensed.suggest(home.ctx, {}) if s["entity_id"] == FERN)
    assert (preset["device"], preset["area"], preset["name"]) == (
        "Fern", "Living room", "Fern Soil moisture")
    home.entities[FERN] = entity(FERN, "Fern moisture", device_class="moisture",
                                 unit_of_measurement="%")
    assert next(s for s in sensed.suggest(home.ctx, {}) if s["entity_id"] == FERN)["device"] == ""
