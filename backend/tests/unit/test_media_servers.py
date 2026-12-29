"""Jellyfin and Emby (#354): their differences in one place (mediaserver/flavors.py),
the reads on either (client.py), the TV rows (rows.py) and the shared reader
(service.py). Both servers are a stand-in (tests/doubles/mock_media_server.py)
that refuses a request in the other flavor's form.
"""

from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from homeframe.mediaserver import rows
from homeframe.mediaserver.client import MediaServerClient, MediaServerError, said, valid_id
from homeframe.mediaserver.flavors import EMBY, FLAVORS, JELLYFIN, flavor
from homeframe.mediaserver.service import MediaServers
from tests.doubles.mock_media_server import KEY, VERSIONS, MockMediaServer

NOW = rows.when("2026-12-20T12:00:00.0000000Z") or 0.0

KINDS = ["jellyfin", "emby"]


def run(coro):
    return asyncio.run(coro)


def client(mock: MockMediaServer, *, key: str = KEY, user: str = "") -> MediaServerClient:
    return MediaServerClient(FLAVORS[mock.kind], lambda: "http://media.test:8096",
                             lambda: key, lambda: user, transport=mock.transport())


class Config:
    """The connection store, as service.py reads it."""

    def __init__(self, kinds=("jellyfin",)) -> None:
        self._kinds = list(kinds)
        self.names: dict[str, str] = {}

    def kinds(self):
        return list(self._kinds)

    def configured(self, kind):
        return kind in self._kinds

    def server(self, kind):
        return {"name": self.names.get(kind, "")}

    def public(self, kind):
        return {"kind": kind, "configured": self.configured(kind)}


def service(tmp_path: Path, *mocks: MockMediaServer) -> MediaServers:
    return MediaServers(Config([m.kind for m in mocks]), tmp_path,
                        clients={m.kind: client(m) for m in mocks}, clock=lambda: NOW)


# --- the differences ---------------------------------------------------------------


def test_each_signs_in_its_own_way() -> None:
    jf = JELLYFIN.headers("k-1")
    assert jf["Authorization"].startswith("MediaBrowser ")
    assert 'Token="k-1"' in jf["Authorization"]
    assert "X-Emby-Token" not in jf
    assert EMBY.headers("k-1")["X-Emby-Token"] == "k-1"
    assert "Authorization" not in EMBY.headers("k-1")


@pytest.mark.parametrize(("kind", "given", "base"), [
    ("jellyfin", "http://host:8096/", "http://host:8096"),
    ("jellyfin", "http://host/jellyfin", "http://host/jellyfin"),
    ("jellyfin", "http://host:8096/web/index.html", "http://host:8096"),
    ("emby", "http://host:8096", "http://host:8096/emby"),
    ("emby", "http://host:8096/emby/", "http://host:8096/emby"),
    ("emby", "http://host:8096/web", "http://host:8096/emby"),
])
def test_where_each_api_is(kind: str, given: str, base: str) -> None:
    assert flavor(kind).api_base(given) == base


def test_jellyfin_asks_by_query_and_emby_under_the_user() -> None:
    assert JELLYFIN.items("u") == ("/Items", {"userId": "u"})
    assert JELLYFIN.resume("u") == ("/UserItems/Resume", {"userId": "u"})
    assert JELLYFIN.played("u", "i") == ("/UserPlayedItems/i", {"userId": "u"})
    assert EMBY.items("u") == ("/Users/u/Items", {})
    assert EMBY.resume("u") == ("/Users/u/Items/Resume", {})
    assert EMBY.played("u", "i") == ("/Users/u/PlayedItems/i", {})
    assert JELLYFIN.package == "org.jellyfin.androidtv"
    assert EMBY.package == "tv.emby.embyatv"
    with pytest.raises(ValueError):
        flavor("plex")


def test_an_item_id_is_hex_digits_or_dashes() -> None:
    assert valid_id("a" * 32) and valid_id("103")
    assert valid_id("0f8fad5b-d9cb-469f-a165-70867728950e")
    assert not valid_id("") and not valid_id("../etc") and not valid_id("a b") and not valid_id("é")
    assert not valid_id("1" * 65)


# --- the rows (pure) -------------------------------------------------------------------


def test_dotnet_dates_read_as_epoch_seconds() -> None:
    assert rows.when("2026-12-20T12:00:00.0000000Z") == rows.when("2026-12-20T12:00:00Z")
    half = rows.when("2026-12-20T12:00:00.5Z")
    assert half == pytest.approx(rows.when("2026-12-20T12:00:00Z") + 0.5)
    assert rows.when("") is None and rows.when(None) is None and rows.when("nope") is None
    # Without a zone the moment is unknown.
    assert rows.when("2026-12-20T12:00:00") is None


def test_an_episode_card_has_its_shows_poster_and_where_it_is() -> None:
    card = rows.card("jellyfin", {
        "Id": "e1", "Type": "Episode", "Name": "The Tide", "SeriesId": "s1",
        "SeriesName": "Harbor Lights", "ParentIndexNumber": 2, "IndexNumber": 1,
        "SeriesPrimaryImageTag": "t", "RunTimeTicks": 30_000_000_000,
        "UserData": {"PlaybackPositionTicks": 6_000_000_000,
                     "LastPlayedDate": "2026-12-20T10:00:00.0000000Z"},
    })
    assert card == {
        "rating_key": "e1", "server": "jellyfin", "type": "episode",
        "poster": "/media/jellyfin/image/s1/poster", "progress": 0.2, "left_min": 40,
        "title": "Harbor Lights", "year": None, "episode": "S2E1", "episode_title": "The Tide",
        "show_rating_key": "s1", "viewed_at": NOW - 7200,
    }


def test_a_movie_card_and_what_is_left_out() -> None:
    card = rows.card("emby", {"Id": "7", "Type": "Movie", "Name": "Quiet Snow",
                              "ProductionYear": 2024, "ImageTags": {"Primary": "x"}})
    assert card == {"rating_key": "7", "server": "emby", "type": "movie",
                    "poster": "/media/emby/image/7/poster", "title": "Quiet Snow", "year": 2024}
    assert rows.card("emby", {"Id": "8", "Type": "Movie", "Name": "No Art"})["poster"] == ""
    assert rows.card("emby", {"Id": "9", "Type": "Audio"}) is None
    assert rows.card("emby", {"Type": "Movie"}) is None


def test_new_is_unwatched_recent_and_one_card_a_show() -> None:
    day = 86400

    def iso(at: float) -> str:
        from datetime import UTC, datetime

        return datetime.fromtimestamp(at, UTC).strftime("%Y-%m-%dT%H:%M:%S.0000000Z")

    items = [
        {"Id": "e2", "Type": "Episode", "SeriesId": "s", "DateCreated": iso(NOW - day)},
        {"Id": "e1", "Type": "Episode", "SeriesId": "s", "DateCreated": iso(NOW - 2 * day)},
        {"Id": "m1", "Type": "Movie", "DateCreated": iso(NOW - 3 * day)},
        {"Id": "m2", "Type": "Movie", "DateCreated": iso(NOW - 3 * day),
         "UserData": {"Played": True}},
        {"Id": "m3", "Type": "Movie", "DateCreated": iso(NOW - 60 * day)},
        {"Id": "e9", "Type": "Episode", "DateCreated": iso(NOW)},  # no show: left out
    ]
    assert [c["rating_key"] for c in rows.new("jellyfin", items, NOW)] == ["e2", "m1"]


def test_a_library_item_is_what_the_seasons_match_on() -> None:
    item = rows.library_item("jellyfin", {
        "Id": "m", "Type": "Movie", "Name": "Quiet Snow", "ProductionYear": 2024,
        "Genres": ["Holiday"], "Tags": ["Christmas"], "OfficialRating": "PG",
        "ImageTags": {"Primary": "x"}, "DateCreated": "2026-12-18T09:00:00Z",
        "UserData": {"Played": True},
    })
    assert item["labels"] == ["Christmas"] and item["genres"] == ["Holiday"]
    assert item["watched"] is True and item["thumb"] and item["server"] == "jellyfin"
    assert item["type"] == "movie" and item["collections"] == []
    assert rows.library_item("jellyfin", {"Id": "e", "Type": "Episode"}) is None


# --- the client, each flavor -------------------------------------------------------------


@pytest.mark.parametrize("kind", KINDS)
def test_each_flavor_reads_its_server(kind: str) -> None:
    mock = MockMediaServer(kind)
    c = client(mock)
    assert run(c.identity()) == {"name": "Den Server", "version": VERSIONS[kind], "id": "srv-1"}
    # The first administrator's rows, with no user named.
    assert run(c.user_id()) == mock.id["admin"]
    assert [i["Id"] for i in run(c.resume(20))] == [mock.id["movie"]]
    assert [i["Id"] for i in run(c.next_up(20))] == [mock.id["ep1"]]
    assert {i["Id"] for i in run(c.favorites(20))} == {mock.id["movie"], mock.id["show"]}
    every = [path for _method, path in mock.asked]
    if kind == "emby":
        assert all(path.startswith("/emby/") for path in every)
        assert f"/emby/Users/{mock.id['admin']}/Items/Resume" in every
    else:
        assert "/UserItems/Resume" in every and "/Items" in every


@pytest.mark.parametrize("kind", KINDS)
def test_a_named_user_or_none_by_that_name(kind: str) -> None:
    mock = MockMediaServer(kind)
    assert run(client(mock, user="kiddo").user_id()) == mock.id["kid"]
    with pytest.raises(MediaServerError) as err:
        run(client(mock, user="Nobody").user_id())
    assert err.value.code == "no_user"


@pytest.mark.parametrize("kind", KINDS)
def test_a_wrong_key_and_a_server_away_say_so(kind: str) -> None:
    mock = MockMediaServer(kind)
    with pytest.raises(MediaServerError) as err:
        run(client(mock, key="wrong").identity())
    assert err.value.code == "invalid_key"
    assert "wrong" not in str(err.value)
    mock.down = True
    with pytest.raises(MediaServerError) as err:
        run(client(mock).identity())
    assert err.value.code == "unreachable"
    assert said("invalid_key", FLAVORS[kind].name) == f"{FLAVORS[kind].name} refused the API key"


def test_without_an_address_or_key_it_is_not_set_up() -> None:
    c = MediaServerClient(JELLYFIN, lambda: "", lambda: KEY)
    assert not c.configured
    with pytest.raises(MediaServerError) as err:
        run(c.identity())
    assert err.value.code == "not_configured"


@pytest.mark.parametrize("kind", KINDS)
def test_watch_on_tv_finds_a_movie_and_a_shows_next_episode(kind: str) -> None:
    mock = MockMediaServer(kind)
    c = client(mock)
    assert run(c.find_playable("movie", "quiet  snow", 2024)) == {
        "rating_key": mock.id["movie"], "title": "Quiet Snow"}
    assert run(c.find_playable("tv", "Harbor Lights")) == {
        "rating_key": mock.id["ep1"], "title": "The Tide"}
    assert run(c.find_playable("movie", "Not Here")) is None
    # A show with nothing next: its first unwatched episode, else its first.
    for episode in mock.episodes:
        episode["UserData"]["Played"] = True
    assert run(c.find_playable("tv", "Harbor Lights"))["rating_key"] == mock.id["ep0"]


@pytest.mark.parametrize("kind", KINDS)
def test_mark_watched_is_the_users_and_checks_the_id(kind: str) -> None:
    mock = MockMediaServer(kind)
    c = client(mock)
    run(c.mark_played(mock.id["movie"], watched=True))
    run(c.mark_played(mock.id["old"], watched=False))
    assert mock.played == {mock.id["movie"]: True, mock.id["old"]: False}
    with pytest.raises(ValueError):
        run(c.mark_played("../Users", watched=True))


# --- the shared reader -----------------------------------------------------------------


@pytest.mark.parametrize("kind", KINDS)
def test_the_rows_a_tv_is_sent(tmp_path: Path, kind: str) -> None:
    mock = MockMediaServer(kind)
    reader = service(tmp_path, mock)
    assert run(reader.refresh(kind)) is True
    view = reader.tv_view()["servers"]
    assert [(s["kind"], s["app"]) for s in view] == [(kind, FLAVORS[kind].package)]
    got = view[0]["rows"]
    i = mock.id
    # New: Quiet Snow (18 Dec) and one card for Harbor Lights (its newest episode, 19 Dec).
    assert [c["rating_key"] for c in got["new"]] == [i["ep1"], i["movie"]]
    assert [c["rating_key"] for c in got["continue"]] == [i["movie"]]
    assert got["continue"][0]["progress"] == 0.3 and got["continue"][0]["left_min"] == 70
    assert [c["rating_key"] for c in got["next_up"]] == [i["ep1"]]
    assert {c["type"] for c in got["favorites"]} == {"movie", "show"}
    assert all(c["server"] == kind for row in got.values() for c in row)
    # Kept on disk: a restart has them before the next read.
    again = MediaServers(Config([kind]), tmp_path, clients={kind: client(mock)})
    assert again.tv_view()["servers"][0]["rows"] == got


def test_a_server_away_keeps_the_rows_and_says_why(tmp_path: Path) -> None:
    mock = MockMediaServer("jellyfin")
    reader = service(tmp_path, mock)
    run(reader.refresh("jellyfin"))
    before = reader.tv_view()
    mock.down = True
    assert run(reader.refresh("jellyfin")) is False
    assert reader.tv_view() == before
    assert reader.errors["jellyfin"] == "unreachable"


def test_artwork_is_fetched_once_and_never_for_a_bad_id(tmp_path: Path) -> None:
    mock = MockMediaServer("emby")
    reader = service(tmp_path, mock)
    path = run(reader.image("emby", mock.id["movie"], "poster"))
    assert path is not None and path.read_bytes() == f"img:{mock.id['movie']}:Primary".encode()
    asked = len(mock.asked)
    assert run(reader.image("emby", mock.id["movie"], "poster")) == path
    assert len(mock.asked) == asked
    assert run(reader.image("emby", mock.id["movie"], "art")).read_bytes().endswith(b"Backdrop")
    assert run(reader.image("emby", "../../x", "poster")) is None
    assert run(reader.image("emby", mock.id["movie"], "thumb")) is None
    assert run(reader.image("jellyfin", mock.id["movie"], "poster")) is None  # not set up
    # The key never went anywhere but the server.
    assert all(h.get("x-emby-token") == KEY for h in mock.headers_seen)


def test_search_asks_every_server_and_skips_one_away(tmp_path: Path) -> None:
    jf, emby = MockMediaServer("jellyfin"), MockMediaServer("emby")
    reader = service(tmp_path, jf, emby)
    found = run(reader.search("harbor"))
    assert [(c["server"], c["type"]) for c in found] == [("jellyfin", "show"), ("emby", "show")]
    emby.down = True
    assert [c["server"] for c in run(reader.search("harbor"))] == ["jellyfin"]
    assert run(reader.search("   ")) == []


def test_watch_on_tv_tries_each_server_in_turn(tmp_path: Path) -> None:
    jf, emby = MockMediaServer("jellyfin"), MockMediaServer("emby")
    jf.items = [i for i in jf.items if i["Name"] != "Quiet Snow"]
    reader = service(tmp_path, jf, emby)
    assert run(reader.find_playable("movie", "Quiet Snow")) == (
        "emby", {"rating_key": emby.id["movie"], "title": "Quiet Snow"})


def test_the_seasons_scan_marks_a_collections_members(tmp_path: Path) -> None:
    mock = MockMediaServer("jellyfin")
    reader = service(tmp_path, mock)
    items = {i["title"]: i for i in run(reader.scan("jellyfin", collections=["Christmas"]))}
    assert set(items) == {"Quiet Snow", "Long Ago", "Harbor Lights"}
    assert items["Quiet Snow"]["collections"] == ["Christmas Movies"]
    assert items["Long Ago"]["collections"] == []
    assert items["Long Ago"]["watched"] is True


def test_an_action_marks_watched_and_rejects_the_rest(tmp_path: Path) -> None:
    mock = MockMediaServer("jellyfin")
    reader = service(tmp_path, mock)

    async def go() -> None:
        await reader.action("jellyfin", mock.id["movie"], "watched")
        with pytest.raises(ValueError):
            await reader.action("jellyfin", mock.id["movie"], "hide")
        with pytest.raises(ValueError):
            await reader.action("plex", mock.id["movie"], "watched")
        await asyncio.sleep(0)

    run(go())
    assert mock.played == {mock.id["movie"]: True}
