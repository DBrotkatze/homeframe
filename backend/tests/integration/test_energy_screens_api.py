"""Energy on the screens' endpoints (api/energy.py, #347): off until a person
turns it on, the picks kept and checked, and nothing made up without data."""

from __future__ import annotations

from tests.conftest import AdminClient


def _feature_on(admin_client: AdminClient) -> bool:
    listed = admin_client.get("/api/features").json()
    found = [
        f
        for group in listed.values()
        if isinstance(group, list)
        for f in group
        if isinstance(f, dict) and f.get("id") == "energy_screens"
    ]
    return bool(found and found[0].get("enabled"))


def test_off_until_turned_on_from_its_own_page(admin_client: AdminClient) -> None:
    assert admin_client.get("/api/energy/now").json() == {"on": False}
    first = admin_client.get("/api/energy").json()
    assert first["on"] is False
    assert first["settings"] == {
        "entities": {},
        "cheap_below": None,
        "solar_spare_w": 1000,
        "car_name": "",
    }
    assert not _feature_on(admin_client)

    saved = admin_client.put(
        "/api/energy",
        json={
            **first["settings"],
            "on": True,
            "cheap_below": 0.12,
            "entities": {
                "house_power": "sensor.house_power",
                "car_charging": "binary_sensor.car_charging",
            },
        },
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["on"] is True
    assert body["settings"]["entities"] == {
        "house_power": "sensor.house_power",
        "car_charging": "binary_sensor.car_charging",
    }
    assert body["found"]["house_power"]["source"] == "picked"
    assert "on" not in body["settings"]
    assert _feature_on(admin_client)
    # No Home Assistant here: nothing read, so nothing said, not a zero.
    assert admin_client.get("/api/energy/now").json() == {"on": True}

    off = admin_client.put("/api/energy", json={**body["settings"], "on": False})
    assert off.json()["on"] is False
    assert not _feature_on(admin_client)
    assert admin_client.get("/api/energy/now").json() == {"on": False}
    # The picks are kept for when it is turned back on.
    assert admin_client.get("/api/energy").json()["settings"]["cheap_below"] == 0.12


def test_a_bad_pick_is_refused(admin_client: AdminClient) -> None:
    settings = admin_client.get("/api/energy").json()["settings"]
    for bad in (
        {"house_power": "not an id"},
        {"attic": "sensor.x"},
        {"solar_power": "light.kitchen"},
    ):
        assert (
            admin_client.put("/api/energy", json={**settings, "entities": bad}).status_code == 422
        )
    assert admin_client.put("/api/energy", json={**settings, "solar_spare_w": 5}).status_code == 422


def test_the_settings_are_for_admins(admin_client: AdminClient) -> None:
    from tests.conftest import without_session

    with without_session(admin_client) as anonymous:
        assert anonymous.get("/api/energy").status_code in (401, 403)
        assert anonymous.get("/api/energy/now").status_code in (401, 403)
