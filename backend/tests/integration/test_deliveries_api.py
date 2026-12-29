"""Packages (#348) over the API: off until switched on, the sensors found in
Home Assistant's registry, what a screen is told, settings for admins only,
and the room's Packages tile offered once it is on."""

from __future__ import annotations

import time
from typing import Any

import pytest

from tests.conftest import AdminClient, without_session
from tests.doubles.mock_ha import VALID_TOKEN, MockHA, threaded_mock_ha


def _sensor(entity_id: str, value: str, platform: str) -> tuple[dict[str, Any], dict[str, Any]]:
    registry = {"entity_id": entity_id, "unique_id": f"uid_{entity_id}", "platform": platform,
                "name": None, "original_name": entity_id, "device_id": None, "area_id": None,
                "device_class": None, "original_device_class": None, "unit_of_measurement": None,
                "icon": None, "original_icon": None, "disabled_by": None, "hidden_by": None,
                "entity_category": None}
    state = {"entity_id": entity_id, "state": value, "attributes": {},
             "last_changed": "2026-12-28T15:00:00+00:00",
             "last_updated": "2026-12-28T15:00:00+00:00",
             "context": {"id": entity_id, "parent_id": None, "user_id": None}}
    return registry, state


@pytest.fixture
def ha() -> MockHA:
    with threaded_mock_ha() as runner:
        server = runner.mock
        for entity_id, value in (("sensor.mail_packages_in_transit", "2"),
                                 ("sensor.mail_packages_delivered", "1"),
                                 ("sensor.mail_ups_delivered", "1")):
            registry, state = _sensor(entity_id, value, "mail_and_packages")
            server.state.entity_registry.append(registry)
            server.state.states[entity_id] = state
        yield server


def _synced(client: AdminClient) -> None:
    for _ in range(200):
        if client.get("/api/ha/status").json().get("registry_synced"):
            return
        time.sleep(0.05)
    raise AssertionError("registry never synced")


def _until(read, check, tries: int = 100) -> Any:
    for _ in range(tries):
        body = read()
        if check(body):
            return body
        time.sleep(0.05)
    raise AssertionError(f"never: {body}")


def test_off_until_switched_on_then_the_sensors_say_it(
    admin_client: AdminClient, ha: MockHA
) -> None:
    admin_client.post("/api/setup/ha", json={"base_url": ha.http_url, "token": VALID_TOKEN})
    _synced(admin_client)
    assert admin_client.get("/api/deliveries").json() == {"packages": {"on": False}}
    assert admin_client.put("/api/features/packages", json={"enabled": True}).status_code == 200
    admin = _until(lambda: admin_client.get("/api/deliveries/admin").json(),
                   lambda body: body["view"].get("today") == 3)
    ids = {s["entity_id"] for s in admin["sources"]}
    assert "sensor.mail_packages_in_transit" in ids
    assert admin["settings"]["alert_delivered"] is False
    view = admin_client.get("/api/deliveries").json()["packages"]
    assert view["on"] is True and view["delivered"] == ["UPS"] and view["today"] == 3

    saved = admin_client.put("/api/deliveries/settings", json={
        "alert_porch": True, "ignored": ["sensor.mail_ups_delivered"]})
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["settings"]["alert_porch"] is True
    assert [s["entity_id"] for s in body["ignored"]] == ["sensor.mail_ups_delivered"]
    bad = admin_client.put("/api/deliveries/settings", json={
        "picked": [{"entity_id": "sensor.x", "role": "everything"}]})
    assert bad.status_code == 422

    room = admin_client.get("/api/window/rooms/kitchen").json()
    tile = next(c for c in room["candidates"] if c["kind"] == "packages")
    assert tile["key"] == "packages" and tile.get("default") is False


def test_the_settings_are_for_admins(admin_client: AdminClient, ha: MockHA) -> None:
    with without_session(admin_client) as anonymous:
        assert anonymous.get("/api/deliveries/admin").status_code in (401, 403)
        assert anonymous.put("/api/deliveries/settings", json={}).status_code in (401, 403)
        assert anonymous.get("/api/deliveries").status_code in (401, 403)
