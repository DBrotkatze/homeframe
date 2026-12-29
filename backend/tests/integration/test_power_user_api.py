"""Power-user tools (#359): a board's history says who changed what and draws
a version before it is put back, Activity names the board, where a device is
used, and Homeframe's own nightly backup. Made-up names throughout.
"""

from __future__ import annotations

import os
from datetime import datetime, timedelta

from homeframe.system import auto_backup
from tests.conftest import AdminClient
from tests.doubles.boards import lights, window_board


def _board(name: str = "Kitchen", *entities: str) -> dict:
    return window_board("kitchen", name=name, tiles=lights(*(entities or ("light.kitchen_main",))))


def _sentences(admin_client: AdminClient) -> list[str]:
    return [item["sentence"] for item in admin_client.get("/api/activity").json()["items"]]


# --- history ------------------------------------------------------------------


def test_each_version_says_who_published_it_and_what_changed(admin_client: AdminClient) -> None:
    admin_client.put("/api/dashboards/kitchen", json=_board("Kitchen", "light.kitchen_main"))
    admin_client.post("/api/dashboards/kitchen/publish")
    admin_client.put(
        "/api/dashboards/kitchen",
        json=_board("Kitchen", "light.kitchen_main", "light.kitchen_table"),
    )
    admin_client.post("/api/dashboards/kitchen/publish")

    newest, first = admin_client.get("/api/dashboards/kitchen/versions").json()["versions"]
    assert newest["by_name"] == "Admin"
    assert newest["live"] is True and first["live"] is False
    assert newest["changes"]["count"] == 1
    assert len(newest["changes"]["added"]) == 1
    assert first["changes"] == {"first": True, "count": 0}


def test_a_rename_is_said_as_one(admin_client: AdminClient) -> None:
    admin_client.put("/api/dashboards/kitchen", json=_board("Kitchen"))
    admin_client.post("/api/dashboards/kitchen/publish")
    admin_client.put("/api/dashboards/kitchen", json=_board("Galley"))
    admin_client.post("/api/dashboards/kitchen/publish")

    newest = admin_client.get("/api/dashboards/kitchen/versions").json()["versions"][0]
    assert newest["changes"]["renamed"] == {"from": "Kitchen", "to": "Galley"}


def test_a_rollback_says_who_and_which_version_it_put_back(admin_client: AdminClient) -> None:
    admin_client.put("/api/dashboards/kitchen", json=_board("One"))
    first = admin_client.post("/api/dashboards/kitchen/publish").json()["version"]
    admin_client.put("/api/dashboards/kitchen", json=_board("Two"))
    admin_client.post("/api/dashboards/kitchen/publish")
    admin_client.post(f"/api/dashboards/kitchen/rollback/{first}")

    newest = admin_client.get("/api/dashboards/kitchen/versions").json()["versions"][0]
    assert newest["restored_from"] == first
    assert newest["by_name"] == "Admin"
    assert newest["name"] == "One"


def test_a_version_can_be_looked_at_without_changing_anything(
    admin_client: AdminClient, app
) -> None:
    admin_client.put("/api/dashboards/kitchen", json=_board("Kitchen", "light.kitchen_main"))
    first = admin_client.post("/api/dashboards/kitchen/publish").json()["version"]
    admin_client.put(
        "/api/dashboards/kitchen",
        json=_board("Kitchen", "light.kitchen_main", "light.kitchen_table"),
    )
    admin_client.post("/api/dashboards/kitchen/publish")
    live_before = app.state.ctx.dashboards.get_published("kitchen").version

    seen = admin_client.get(f"/api/dashboards/kitchen/versions/{first}")
    assert seen.status_code == 200, seen.text
    body = seen.json()
    assert body["version"] == first
    assert body["window"]["tiles"] == lights("light.kitchen_main")
    assert body["entity_ids"] == ["light.kitchen_main"]
    # Rolling back would take the table light off.
    assert len(body["rollback_changes"]["removed"]) == 1
    # Looking published nothing.
    assert app.state.ctx.dashboards.get_published("kitchen").version == live_before


def test_a_version_not_kept_is_a_404(admin_client: AdminClient) -> None:
    admin_client.put("/api/dashboards/kitchen", json=_board())
    assert admin_client.get("/api/dashboards/kitchen/versions/9").status_code == 404


def test_activity_names_the_board(admin_client: AdminClient) -> None:
    admin_client.put("/api/dashboards/kitchen", json=_board("Kitchen"))
    first = admin_client.post("/api/dashboards/kitchen/publish").json()["version"]
    admin_client.post(f"/api/dashboards/kitchen/rollback/{first}")
    admin_client.post("/api/dashboards/kitchen/duplicate")

    said = _sentences(admin_client)
    assert "Admin published the board “Kitchen”." in said
    assert "Admin saved changes to the board “Kitchen”." in said
    assert f"Admin put the board “Kitchen” back to version {first}." in said
    assert "Admin made “Kitchen (copy)”, a copy of the board “Kitchen”." in said


# --- where a device is used -------------------------------------------------------


def test_where_a_device_is_used_names_boards_rules_alerts_and_screens(
    admin_client: AdminClient,
) -> None:
    admin_client.put("/api/dashboards/kitchen", json=_board("Kitchen", "light.kitchen_main"))
    admin_client.put(
        "/api/rules/night-lamp",
        json={
            "id": "night-lamp",
            "name": "Lamp at night",
            "trigger": {"type": "entity_state", "entity_id": "light.kitchen_main", "to": "on"},
            "action": {"type": "toast", "message": "The lamp is on"},
            "scope": {"kind": "global"},
        },
    )
    alerts = admin_client.get("/api/alerts").json()["alerts"]
    jammed = next(r for r in alerts if r["id"] == "lock_jammed")
    rule = {**jammed, "entity_ids": ["light.kitchen_main"]}
    assert admin_client.put("/api/alerts/lock_jammed", json=rule).status_code == 200
    admin_client.post("/api/panels", json={"id": "hall", "name": "Hall screen"})
    admin_client.patch("/api/panels/hall", json={"screen": {"night_follows": "light.kitchen_main"}})

    uses = admin_client.get("/api/ha/uses", params={"entity_id": "light.kitchen_main"}).json()
    found = uses["uses"]["light.kitchen_main"]
    assert [use["kind"] for use in found] == ["board", "rule", "alert", "screen"]
    board = found[0]
    assert board["name"] == "Kitchen" and board["href"] == "#/design/board/kitchen"
    assert found[1]["name"] == "Lamp at night" and found[1]["where"] == "trigger"
    assert found[3]["name"] == "Hall screen" and found[3]["where"] == "night"

    everything = admin_client.get("/api/ha/uses").json()["uses"]
    assert "light.kitchen_main" in everything


def test_where_used_refuses_what_is_not_an_entity_id(admin_client: AdminClient) -> None:
    assert admin_client.get("/api/ha/uses", params={"entity_id": "kitchen"}).status_code == 422


def test_a_device_nothing_names_is_used_nowhere(admin_client: AdminClient) -> None:
    body = admin_client.get("/api/ha/uses", params={"entity_id": "light.nowhere"}).json()
    assert body == {"uses": {"light.nowhere": []}}


# --- the nightly backup -------------------------------------------------------------


def test_the_schedule_is_on_at_three_as_it_comes(admin_client: AdminClient) -> None:
    body = admin_client.get("/api/backup/schedule").json()
    assert body["enabled"] is True and body["at"] == "03:00"
    assert body["copies"] == [] and body["last_copy"] is None
    assert body["next_at"]


def test_the_schedule_can_be_turned_off_and_moved(admin_client: AdminClient) -> None:
    saved = admin_client.put("/api/backup/schedule", json={"enabled": False, "at": "04:30"})
    assert saved.status_code == 200
    assert saved.json()["enabled"] is False and saved.json()["next_at"] is None
    assert admin_client.get("/api/backup/schedule").json()["at"] == "04:30"
    assert "Admin turned the nightly backup off." in _sentences(admin_client)
    late = admin_client.put("/api/backup/schedule", json={"enabled": True, "at": "25:00"})
    assert late.status_code == 422


def test_a_nightly_copy_is_the_export_and_downloads(admin_client: AdminClient, app) -> None:
    admin_client.put("/api/dashboards/kitchen", json=_board("Kitchen"))
    ctx = app.state.ctx
    path = auto_backup.make_copy(ctx)
    assert oct(os.stat(path).st_mode & 0o777) == "0o600"

    body = admin_client.get("/api/backup/schedule").json()
    assert body["last_copy"]["name"] == path.name
    copy = admin_client.get(f"/api/backup/copies/{path.name}").json()
    assert [board["id"] for board in copy["dashboards"]] == ["kitchen"]
    assert admin_client.get("/api/backup/copies/..%2Fschedule.json").status_code == 404
    assert "Homeframe made its nightly backup." in _sentences(admin_client)


def test_a_copy_is_due_once_a_day_after_its_hour(app) -> None:
    ctx = app.state.ctx
    morning = datetime(2026, 12, 29, 2, 59).astimezone()
    assert auto_backup.due(ctx, morning) is False
    later = morning + timedelta(minutes=2)
    assert auto_backup.due(ctx, later) is True
    auto_backup.make_copy(ctx, later)
    assert auto_backup.due(ctx, later + timedelta(hours=3)) is False
    assert auto_backup.due(ctx, later + timedelta(days=1)) is True


def test_only_the_last_week_of_copies_is_kept(app) -> None:
    ctx = app.state.ctx
    start = datetime(2026, 12, 1, 3, 30).astimezone()
    for day in range(10):
        auto_backup.make_copy(ctx, start + timedelta(days=day))
    kept = [copy["day"] for copy in auto_backup.copies(ctx)]
    assert len(kept) == auto_backup.KEEP
    assert kept[0] == "2026-12-10"
