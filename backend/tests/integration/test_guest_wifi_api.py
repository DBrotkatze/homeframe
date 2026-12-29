"""The guests' Wi-Fi over the API (#351, moments/wifi.py): saved only as the
guest network, kept in the secret store, switching its feature, shown only on
the screens it is for, the password in words only where the profile allows."""

from __future__ import annotations

import pytest

from homeframe.models.panel import Room
from homeframe.moments import wifi as guest_wifi
from homeframe.tv import pubsub
from tests.conftest import AdminClient, without_session
from tests.doubles.boards import window_board

PASSWORD = "welcome-in-42"  # noqa: S105 - a test's made-up guest password


@pytest.fixture(autouse=True)
def tv_data(tmp_path, monkeypatch):
    monkeypatch.setenv("HOMEFRAME_TV_DATA", str(tmp_path / "tv"))
    monkeypatch.setenv("HOMEFRAME_TV_BUNDLED", str(tmp_path / "bundled"))
    (tmp_path / "bundled").mkdir()

    async def broadcast(message, rooms=None):
        return []

    monkeypatch.setattr(pubsub.hub, "broadcast", broadcast)


def _wall(admin: AdminClient, panel_id: str, room: str) -> str:
    if not admin.get("/api/dashboards").json()["dashboards"]:
        admin.put("/api/dashboards/kitchen-window", json=window_board("kitchen-window"))
        admin.post("/api/dashboards/kitchen-window/publish", params={"force": True})
    created = admin.post("/api/panels", json={
        "id": panel_id, "name": panel_id.replace("-", " ").title(), "room_id": room,
        "dashboard_id": "kitchen-window",
    })
    assert created.status_code == 201, created.text
    return admin.post(f"/api/panels/{panel_id}/token").json()["token"]


def _assign(client: AdminClient, **body) -> None:
    current = client.get("/api/permissions").json()["config"]
    response = client.put("/api/permissions", json={**current, **body})
    assert response.status_code == 200, response.text


def _card(admin: AdminClient, token: str):
    return admin.get("/api/moments/wifi", headers={"X-Panel-Token": token})


@pytest.fixture
def house(admin_client: AdminClient, app):
    ctx = app.state.ctx
    for room_id, name in (("guest_room", "Guest room"), ("kitchen", "Kitchen"),
                          ("kids_room", "Kids' room"), ("porch", "Porch")):
        ctx.panels.save_room(Room(id=room_id, name=name))
    tokens = {
        "guest": _wall(admin_client, "guest-tab", "guest_room"),
        "kitchen": _wall(admin_client, "kitchen-wall", "kitchen"),
        "kids": _wall(admin_client, "kids-tab", "kids_room"),
        "porch": _wall(admin_client, "porch-wall", "porch"),
    }
    _assign(admin_client, screens={"panel:guest-tab": {"profile": "guest"},
                                   "panel:kids-tab": {"profile": "kid"}})
    return admin_client, ctx, tokens


def test_it_is_saved_only_as_the_guest_network_and_the_password_stays_secret(house) -> None:
    admin, ctx, _ = house
    body = {"ssid": "Visitors", "password": PASSWORD, "security": "WPA"}
    # Never the main network: the admin says it is the guest one.
    unticked = admin.put("/api/moments/wifi", json=body)
    assert unticked.status_code == 422 and "guest network" in unticked.text
    short = admin.put("/api/moments/wifi",
                      json={**body, "password": "short", "guest_network": True})
    assert short.status_code == 422
    none = admin.put("/api/moments/wifi", json={"ssid": "Visitors", "guest_network": True})
    assert none.status_code == 422 and "password" in none.text
    saved = admin.put("/api/moments/wifi", json={**body, "guest_network": True})
    assert saved.status_code == 200, saved.text
    assert PASSWORD not in saved.text
    wifi = saved.json()["wifi"]
    assert wifi["ssid"] == "Visitors" and wifi["has_password"] is True and wifi["on"] is True
    assert ctx.secrets.get("wifi_password") == PASSWORD
    # The record of where it shows holds no password; the backup has none either.
    record = guest_wifi._collection(ctx).get(guest_wifi.RECORD_ID)  # noqa: SLF001
    assert PASSWORD not in str(record)
    backup = admin.get("/api/backup")
    assert backup.status_code == 200 and PASSWORD not in backup.text
    # Saving the same name again needs no tick; a new name does.
    again = admin.put("/api/moments/wifi", json={"ssid": "Visitors", "screens": ["kitchen-wall"]})
    assert again.status_code == 200, again.text
    assert again.json()["wifi"]["screens"] == ["kitchen-wall"]
    renamed = admin.put("/api/moments/wifi", json={"ssid": "Main"})
    assert renamed.status_code == 422
    # Forgetting it switches the feature off and empties the store.
    forgot = admin.put("/api/moments/wifi", json={"ssid": ""})
    assert forgot.json()["wifi"] is None and ctx.secrets.get("wifi_password") is None
    from homeframe.features.gates import feature_on

    assert feature_on(ctx, guest_wifi.FEATURE) is False


def test_each_screen_shows_what_its_profile_allows(house) -> None:
    admin, ctx, tokens = house
    # Not set yet: no card anywhere.
    assert _card(admin, tokens["guest"]).status_code == 404
    admin.put("/api/moments/wifi", json={
        "ssid": "Visitors", "password": PASSWORD, "guest_network": True,
        "screens": ["kitchen-wall", "kids-tab"],
    })
    qr = f"WIFI:T:WPA;S:Visitors;P:{PASSWORD};;"
    # A Guest screen: the code (which carries the password) and the name, not the words.
    guest = _card(admin, tokens["guest"])
    assert guest.status_code == 200, guest.text
    assert guest.json()["wifi"] == {"ssid": "Visitors", "security": "WPA", "qr": qr, "words": False}
    # The kitchen (Adult, picked): the words too.
    kitchen = _card(admin, tokens["kitchen"]).json()["wifi"]
    assert kitchen["words"] is True and kitchen["password"] == PASSWORD
    # A Kid screen, picked: the code only.
    kids = _card(admin, tokens["kids"]).json()["wifi"]
    assert kids["words"] is False and "password" not in kids
    # The porch was never picked: nothing, so whoever stands outside gets nothing.
    assert _card(admin, tokens["porch"]).status_code == 404
    # The admin lets everyone see the words.
    admin.put("/api/moments/wifi", json={"ssid": "Visitors", "words": "everyone"})
    assert _card(admin, tokens["guest"]).json()["wifi"]["password"] == PASSWORD
    # The feature switched off under Features: no card anywhere.
    from homeframe.features.gates import switch_on_use

    switch_on_use(ctx, guest_wifi.FEATURE, False)
    assert _card(admin, tokens["kitchen"]).status_code == 404
    assert _card(admin, tokens["guest"]).status_code == 404


def test_a_house_that_set_it_before_the_switch_keeps_it(house) -> None:
    """#142 houses: the Wi-Fi was set and Guest screens showed it; the new
    switch must not take it away on upgrade."""
    admin, ctx, tokens = house
    from homeframe.features.gates import gates_for
    from homeframe.moments import settings as moment_settings

    moment_settings.set_wifi(ctx, "Visitors", PASSWORD, "WPA")
    board = gates_for(ctx)
    record = dict(board._record() or {})  # noqa: SLF001 - an older install's record
    record["enabled"] = {k: v for k, v in (record.get("enabled") or {}).items()
                         if k != guest_wifi.FEATURE}
    board._col.put("features", record)  # noqa: SLF001
    assert _card(admin, tokens["guest"]).status_code == 200
    assert board.switches()[guest_wifi.FEATURE] is True


def test_the_room_offers_a_guest_wifi_tile_once_it_is_set(house) -> None:
    admin, _, _ = house
    from homeframe.api import window

    def offered() -> bool:
        return window._has_guest_wifi(house[1])  # noqa: SLF001

    assert offered() is False
    admin.put("/api/moments/wifi", json={"ssid": "Visitors", "password": PASSWORD,
                                         "guest_network": True})
    assert offered() is True


def test_only_an_admin_sets_it(house) -> None:
    admin, _, tokens = house
    with without_session(admin) as anonymous:
        assert anonymous.put("/api/moments/wifi", json={"ssid": "x"}).status_code in (401, 403)
        assert anonymous.get("/api/moments/wifi").status_code in (401, 403, 404)
