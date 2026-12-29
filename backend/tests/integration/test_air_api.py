"""The air's endpoints (api/air.py, #350): off until a person turns it on, the
settings kept and checked, and the screens' lines."""

from __future__ import annotations

from tests.conftest import AdminClient


def _feature_on(admin_client: AdminClient) -> bool:
    listed = admin_client.get("/api/features").json()
    found = [
        f
        for group in listed.values()
        if isinstance(group, list)
        for f in group
        if isinstance(f, dict) and f.get("id") == "air_quality"
    ]
    return bool(found and found[0].get("enabled"))


def test_off_until_turned_on_from_its_own_page(admin_client: AdminClient) -> None:
    assert admin_client.get("/api/air/now").json() == {"air": []}
    first = admin_client.get("/api/air").json()
    assert first["on"] is False
    assert first["settings"]["outdoor_from"] == 101
    assert first["settings"]["alert"] is False
    assert not _feature_on(admin_client)

    saved = admin_client.put(
        "/api/air",
        json={
            **first["settings"],
            "on": True,
            "outdoor_from": 51,
            "pollen_from": "moderate",
            "sensors": {"sensor.porch_pm25": "outdoor"},
        },
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["on"] is True
    assert (body["settings"]["outdoor_from"], body["settings"]["pollen_from"]) == (51, "moderate")
    assert body["settings"]["sensors"] == {"sensor.porch_pm25": "outdoor"}
    assert "on" not in body["settings"]
    assert _feature_on(admin_client)
    # No Home Assistant here: nothing to read, nothing to say.
    assert admin_client.get("/api/air/now").json() == {"air": []}

    off = admin_client.put("/api/air", json={**body["settings"], "on": False})
    assert off.json()["on"] is False
    assert not _feature_on(admin_client)
    # The levels are kept for when it is turned back on.
    assert admin_client.get("/api/air").json()["settings"]["outdoor_from"] == 51


def test_a_bad_setting_is_refused(admin_client: AdminClient) -> None:
    settings = admin_client.get("/api/air").json()["settings"]
    assert admin_client.put("/api/air", json={**settings, "uv_from": 40}).status_code == 422
    assert (
        admin_client.put(
            "/api/air", json={**settings, "sensors": {"not an id": "indoor"}}
        ).status_code
        == 422
    )
    assert (
        admin_client.put(
            "/api/air", json={**settings, "sensors": {"sensor.x": "attic"}}
        ).status_code
        == 422
    )


def test_the_settings_are_for_admins(admin_client: AdminClient) -> None:
    from tests.conftest import without_session

    with without_session(admin_client) as anonymous:
        assert anonymous.get("/api/air").status_code in (401, 403)
        assert anonymous.get("/api/air/now").status_code in (401, 403)
