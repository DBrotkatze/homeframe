"""Jellyfin and Emby end to end (#354): connecting one under Settings →
Connections, a TV's rows, artwork, search and Mark watched, the seasons
reading it when Plex is not set up, and Watch on TV opening a title in its
TV app. The servers are a stand-in (doubles/mock_media_server.py)."""

from __future__ import annotations

import json
import time

import pytest
from fastapi.testclient import TestClient

from homeframe.mediaserver.client import MediaServerClient
from homeframe.mediaserver.flavors import FLAVORS
from homeframe.mediaserver.service import media_servers_of
from homeframe.tv import server, tv_api
from homeframe.tv import store as tv_store
from homeframe.tv.tv_api import token_hash
from tests.conftest import AdminClient
from tests.doubles.mock_media_server import KEY, MockMediaServer
from tests.unit.test_watch_on_tv import FakeTvs


@pytest.fixture(autouse=True)
def tv_data(tmp_path, monkeypatch):
    monkeypatch.setenv("HOMEFRAME_TV_DATA", str(tmp_path / "tv"))
    monkeypatch.setenv("HOMEFRAME_TV_BUNDLED", str(tmp_path / "bundled"))
    (tmp_path / "bundled").mkdir()


@pytest.fixture
def mocks(app, monkeypatch) -> dict[str, MockMediaServer]:
    stand_ins = {kind: MockMediaServer(kind) for kind in FLAVORS}
    service = media_servers_of(app.state.ctx)
    config = service.config
    service.clients = {
        kind: MediaServerClient(
            FLAVORS[kind], lambda k=kind: config.base_url(k), lambda k=kind: config.api_key(k),
            lambda k=kind: config.user(k), transport=mock.transport())
        for kind, mock in stand_ins.items()
    }
    # What TvRuntime binds at startup (tv/server.py).
    monkeypatch.setattr(tv_api, "media_servers", service)
    return stand_ins


def connect(client: AdminClient, kind: str = "jellyfin", **extra):
    return client.put(f"/api/media-servers/{kind}",
                      json={"base_url": "media.test:8096", "api_key": KEY, **extra})


def _tv(tv_id: str = "den", token: str = "tv-secret", config: dict | None = None):
    tv_store.x(
        "insert into tvs (id, room, name, token_hash, config, created, app_version) "
        "values (?,?,?,?,?,?,?)",
        tv_id, tv_id, "Den TV", token_hash(token), json.dumps(config or {}), time.time(), "1.0",
    )
    return {"x-device-token": token}


def test_off_until_connected(admin_client: AdminClient, mocks) -> None:
    servers = admin_client.get("/api/media-servers").json()["servers"]
    assert [(s["kind"], s["configured"], s["has_key"]) for s in servers] == [
        ("jellyfin", False, False), ("emby", False, False)]


@pytest.mark.parametrize("kind", ["jellyfin", "emby"])
def test_connecting_proves_the_key_and_never_returns_it(
    admin_client: AdminClient, mocks, kind: str
) -> None:
    saved = connect(admin_client, kind)
    assert saved.status_code == 200, saved.text
    assert KEY not in saved.text
    found = saved.json()["connected"]
    assert found["configured"] and found["has_key"] and found["base_url"] == "http://media.test:8096"
    assert found["server"]["name"] == "Den Server"
    # Read at once: the TVs have rows without waiting for the timer.
    assert found["rows"]["continue"] == 1 and found["error"] == ""
    assert KEY not in admin_client.get("/api/media-servers").text
    # The key is in the secret store, not the JSON store.
    ctx = admin_client.raw.app.state.ctx
    assert ctx.secrets.get(f"{kind}.api_key") == KEY
    assert KEY not in json.dumps(ctx.store.collection("config").get("media_servers"))


def test_a_wrong_key_or_user_never_saves(admin_client: AdminClient, mocks) -> None:
    bad = admin_client.put("/api/media-servers/jellyfin",
                           json={"base_url": "media.test:8096", "api_key": "nope"})
    assert bad.status_code == 502
    assert bad.json()["detail"] == "Jellyfin refused the API key"
    nobody = connect(admin_client, user="Nobody")
    assert nobody.status_code == 502 and "no user" in nobody.json()["detail"]
    assert admin_client.put("/api/media-servers/jellyfin",
                            json={"base_url": "ftp://x"}).status_code == 422
    assert admin_client.put("/api/media-servers/plex",
                            json={"base_url": "media.test"}).status_code == 422
    assert not admin_client.get("/api/media-servers").json()["servers"][0]["configured"]


def test_saving_again_keeps_the_key_and_disconnecting_forgets_it(
    admin_client: AdminClient, mocks
) -> None:
    assert connect(admin_client).status_code == 200
    again = admin_client.put("/api/media-servers/jellyfin",
                             json={"base_url": "http://media.test:8096/web/index.html",
                                   "user": "Kiddo"})
    assert again.status_code == 200, again.text
    assert again.json()["connected"]["user"] == "Kiddo"
    gone = admin_client.delete("/api/media-servers/jellyfin").json()["servers"][0]
    assert not gone["configured"] and not gone["has_key"]
    assert admin_client.post("/api/media-servers/jellyfin/refresh").status_code == 409


def test_a_tv_gets_the_rows_artwork_and_search(admin_client: AdminClient, mocks) -> None:
    tv = TestClient(server.create_tv_app())
    headers = _tv(config={"library_rows": True})
    assert tv.get("/api/tv/library", headers=headers).json() == {"servers": []}
    connect(admin_client, "emby")

    cfg = tv.get("/api/tv/config", headers=headers).json()
    assert cfg["media_servers"] == [{"kind": "emby", "name": "Den Server",
                                     "app": "tv.emby.embyatv"}]
    assert cfg["config"]["library_rows"] is True
    assert KEY not in json.dumps(cfg)

    rows = tv.get("/api/tv/library", headers=headers).json()["servers"][0]["rows"]
    movie = mocks["emby"].id["movie"]
    assert rows["continue"][0]["rating_key"] == movie
    poster = rows["continue"][0]["poster"]
    assert poster == f"/media/emby/image/{movie}/poster"
    image = tv.get(poster, headers=headers)
    assert image.status_code == 200 and image.content.endswith(b"Primary")
    assert tv.get(f"/media/emby/image/{movie}/poster").status_code == 401
    assert tv.get("/media/emby/image/..%2F..%2Fx/poster", headers=headers).status_code == 404

    found = tv.get("/api/tv/library/search", params={"q": "snow"}, headers=headers).json()
    assert [r["title"] for r in found["results"]] == ["Quiet Snow"]
    assert tv.get("/api/tv/library", headers={"x-device-token": "nope"}).status_code == 401


def test_a_tv_marks_a_title_watched(admin_client: AdminClient, mocks) -> None:
    tv = TestClient(server.create_tv_app())
    headers = _tv()
    connect(admin_client)
    movie = mocks["jellyfin"].id["movie"]
    done = tv.post("/api/tv/library/action", headers=headers,
                   json={"server": "jellyfin", "rating_key": movie, "action": "watched"})
    assert done.status_code == 200, done.text
    assert mocks["jellyfin"].played == {movie: True}
    assert tv.post("/api/tv/library/action", headers=headers,
                   json={"server": "emby", "rating_key": movie, "action": "watched"}
                   ).status_code == 404
    assert tv.post("/api/tv/library/action", headers=headers,
                   json={"server": "jellyfin", "rating_key": "../x", "action": "watched"}
                   ).status_code == 422


def test_a_tv_may_turn_its_rows_on_itself(admin_client: AdminClient, mocks) -> None:
    assert "library_rows" in tv_api.TV_EDITABLE


def test_the_seasons_read_jellyfin_when_plex_is_not_set_up(
    admin_client: AdminClient, mocks
) -> None:
    ctx = admin_client.raw.app.state.ctx
    assert ctx.seasons.source() == ""
    connect(admin_client)
    assert ctx.seasons.source() == "jellyfin"
    assert ctx.seasons.library_public()["items"] == 3
    titles = {i["title"]: i for i in ctx.seasons.search("snow")}
    assert titles["Quiet Snow"]["rating_key"] == mocks["jellyfin"].id["movie"]


def test_watch_on_tv_opens_a_jellyfin_title_on_a_homeframe_tv(
    admin_client: AdminClient, mocks
) -> None:
    ctx = admin_client.raw.app.state.ctx
    connect(admin_client)
    ctx.watch._tvs = FakeTvs(online={"office"})
    played = admin_client.post("/api/media/watch", json={
        "target": "Office", "media_type": "tv", "title": "Harbor Lights"})
    assert played.status_code == 200, played.text
    body = played.json()
    assert body["ok"], body
    assert body["steps"][-1]["detail"] == "Opened “The Tide” in Jellyfin on Office"
    assert ctx.watch._tvs.played == [("office", {
        "rating_key": mocks["jellyfin"].id["ep1"], "machine_id": "", "title": "The Tide",
        "server": "jellyfin"})]
