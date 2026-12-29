"""Chores made by sensors (#352), end to end: `/api/chores/sensors` is off until
a person turns it on, a rule's chore is saved and removed there and audited,
the presets come from the house's own entities, and against a mock Home
Assistant a dry plant makes its chore and watering it clears it. A made-up
family.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Iterator
from datetime import datetime

import pytest

from homeframe.chores.service import chores_of
from tests.conftest import AdminClient
from tests.doubles.mock_ha import VALID_TOKEN, ThreadedMockHA, threaded_mock_ha

FERN = "sensor.fern_moisture"


def add_entity(ha: ThreadedMockHA, entity_id: str, name: str, state: str, *,
               device_class: str | None = None, unit: str | None = None) -> None:
    house = ha.mock.state
    house.entity_registry.append({
        "entity_id": entity_id, "unique_id": f"uid_{entity_id}",
        "platform": "mqtt", "name": None, "original_name": name,
        "device_id": None, "area_id": None, "device_class": None,
        "original_device_class": device_class, "unit_of_measurement": unit, "icon": None,
        "original_icon": None, "disabled_by": None, "hidden_by": None, "entity_category": None,
    })
    attributes = {"friendly_name": name}
    if device_class:
        attributes["device_class"] = device_class
    if unit:
        attributes["unit_of_measurement"] = unit
    house.states[entity_id] = {
        "entity_id": entity_id, "state": state, "attributes": attributes,
        "last_changed": "2025-07-25T12:00:00+00:00", "last_updated": "2025-07-25T12:00:00+00:00",
        "context": {"id": "01", "parent_id": None, "user_id": None},
    }


def until(check: Callable[[], object], what: str, seconds: float = 10.0):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        found = check()
        if found:
            return found
        time.sleep(0.05)
    raise AssertionError(f"timed out waiting for {what}")


def fern_chore(person: str, **rule) -> dict:
    return {
        "id": "water-fern", "name": "Water the fern", "assignee": person, "points": 1,
        "sensor_rule": {"entity_id": FERN, "op": "below", "value": 20, "margin": 5,
                        "hold_minutes": 0, "preset": "plant", **rule},
    }


def audited(ctx, action: str) -> list[dict]:
    return [e for e in ctx.audit.tail(50) if e["action"] == action]


@pytest.fixture
def ctx(admin_client: AdminClient):
    return admin_client.raw.app.state.ctx


@pytest.fixture
def robin(admin_client: AdminClient) -> str:
    made = admin_client.post("/api/chores/profiles", json={"name": "Robin"})
    assert made.status_code == 201, made.text
    return made.json()["id"]


def test_off_until_a_rule_is_added_and_every_change_is_audited(
    admin_client: AdminClient, ctx, robin: str
) -> None:
    first = admin_client.get("/api/chores/sensors").json()
    assert first == {"on": False, "rules": [], "presets": []}

    # A rule needs its rule, and its person.
    no_rule = {k: v for k, v in fern_chore(robin).items() if k != "sensor_rule"}
    assert admin_client.put("/api/chores/sensors/water-fern", json=no_rule).status_code == 422
    assert admin_client.put("/api/chores/sensors/water-fern",
                            json=fern_chore("local_nobody")).status_code == 422
    assert admin_client.put("/api/chores/sensors/water-fern",
                            json=fern_chore(robin, value=None)).status_code == 422

    saved = admin_client.put("/api/chores/sensors/water-fern", json=fern_chore(robin))
    assert saved.status_code == 200, saved.text
    view = admin_client.get("/api/chores/sensors").json()
    assert view["on"] is True
    assert [r["chore"]["id"] for r in view["rules"]] == ["water-fern"]
    assert view["rules"][0]["chore"]["sensor_rule"]["value"] == 20
    assert (view["rules"][0]["open"], view["rules"][0]["value"]) == (False, None)
    line = audited(ctx, "chores.sensors.rule.set")[0]
    assert (line["target"], line["detail"]["op"], line["detail"]["chore"]) == (
        FERN, "below", "water-fern")

    # Off from its own page, and on again.
    off = admin_client.put("/api/chores/sensors", json={"on": False}).json()
    assert off["on"] is False
    assert audited(ctx, "chores.sensors.switch")[0]["detail"] == {"on": False}
    assert admin_client.put("/api/chores/sensors", json={"on": True}).json()["on"] is True

    # Only a rule's chore is removed here.
    plain = {"id": "tidy", "name": "Tidy up", "assignee": robin, "points": 1}
    assert admin_client.put("/api/chores/setup/chores/tidy", json=plain).status_code == 200
    assert admin_client.delete("/api/chores/sensors/tidy").status_code == 404
    assert admin_client.delete("/api/chores/sensors/water-fern").status_code == 200
    assert admin_client.get("/api/chores/sensors").json()["rules"] == []
    assert audited(ctx, "chores.sensors.rule.remove")[0]["target"] == FERN
    assert [c["id"] for c in admin_client.get("/api/chores/setup").json()["chores"]] == ["tidy"]


@pytest.fixture
def ha() -> Iterator[ThreadedMockHA]:
    """The mock house, with a fern's moisture sensor reading wet."""
    with threaded_mock_ha() as runner:
        add_entity(runner, FERN, "Fern moisture", "40", device_class="moisture", unit="%")
        yield runner


def test_a_dry_fern_makes_its_chore_and_watering_it_clears_it(
    admin_client: AdminClient, ha: ThreadedMockHA, ctx
) -> None:
    admin_client.post("/api/setup/ha", json={"base_url": ha.mock.http_url, "token": VALID_TOKEN})
    until(lambda: "person_sam" in {
        p["id"] for p in admin_client.get("/api/chores/setup").json()["people"]
    }, "the household from Home Assistant")
    chores_of(ctx)._clock = lambda: datetime(2026, 11, 4, 10, 0).astimezone()  # noqa: SLF001

    # Suggested from the house's own entities.
    found = until(lambda: admin_client.get("/api/chores/sensors").json()["presets"],
                  "the fern among the presets")
    fern = next(p for p in found if p["entity_id"] == FERN)
    assert (fern["kind"], fern["rule"]["op"], fern["rule"]["value"]) == ("plant", "below", 20.0)

    assert admin_client.put("/api/chores/sensors/water-fern",
                            json=fern_chore("person_sam")).status_code == 200
    # Held now, and read as wet.
    until(lambda: chores_of(ctx).store.days()["sensing"].get("water-fern"),
          "the fern to be looked at")
    assert FERN not in {p["entity_id"] for p in
                        admin_client.get("/api/chores/sensors").json()["presets"]}

    def sams() -> list[str]:
        view = admin_client.get("/api/chores/today").json()
        sam = next(p for p in view["people"] if p["id"] == "person_sam")
        return [c["id"] for c in sam["chores"]]

    assert sams() == []
    ha.call(ha.mock.set_state(FERN, "12"))
    until(lambda: sams() == ["water-fern"], "the chore the dry fern made")
    row = admin_client.get("/api/chores/sensors").json()["rules"][0]
    assert (row["open"], row["needs"], row["value"]) == (True, True, 12.0)

    # Under the margin is still dry; past it is watered.
    ha.call(ha.mock.set_state(FERN, "23"))
    time.sleep(0.3)
    assert sams() == ["water-fern"]
    ha.call(ha.mock.set_state(FERN, "45"))
    until(lambda: sams() == [], "the chore to clear itself")

    # In its history, as the sensor's, with no points.
    lines = admin_client.get("/api/chores/history", params={"chore": "water-fern"}).json()
    assert [(e["cleared"], e["person"]) for e in lines["entries"]] == [("sensor", "")]

    # Off: "Now" still reads it, once, and the sensor is not held after.
    off = admin_client.put("/api/chores/sensors", json={"on": False}).json()
    assert (off["on"], off["rules"][0]["value"]) == (False, 45.0)
    again = admin_client.get("/api/chores/sensors").json()["rules"][0]
    assert again["value"] == 45.0
    until(lambda: FERN not in ctx.states._subscribed, "the fern to be let go")  # noqa: SLF001
