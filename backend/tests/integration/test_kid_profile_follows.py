"""Ticking Kid under People gives the Kid profile, and the Permissions page's
Kid ticks Kid under People (#331).

A first-time user ticked Kid for a child and expected that to limit what the
child could do; it only changed the chore chart, and the child stayed Adult.
"""

from __future__ import annotations

from tests.conftest import AdminClient


def profile_of(client: AdminClient, person_id: str) -> str:
    people = client.get("/api/permissions").json()["config"]["people"]
    return people.get(person_id, {}).get("profile", "adult")


def test_ticking_kid_gives_the_kid_profile_and_unticking_takes_it_away(
        admin_client: AdminClient) -> None:
    made = admin_client.patch("/api/people/person_mia",
                              json={"entity_id": "person.mia", "kid": True})
    assert made.status_code == 200, made.text
    assert made.json()["profile"] == "kid"
    assert profile_of(admin_client, "person_mia") == "kid"

    back = admin_client.patch("/api/people/person_mia",
                              json={"entity_id": "person.mia", "kid": False})
    assert back.json()["profile"] == "adult"
    assert profile_of(admin_client, "person_mia") == "adult"


def test_a_kid_added_here_starts_with_the_kid_profile(admin_client: AdminClient) -> None:
    made = admin_client.post("/api/people", json={"name": "Robin", "kid": True})
    assert made.status_code == 201, made.text
    assert made.json()["profile"] == "kid"
    assert profile_of(admin_client, made.json()["id"]) == "kid"


def test_a_profile_chosen_on_purpose_stands(admin_client: AdminClient) -> None:
    current = admin_client.get("/api/permissions").json()["config"]
    saved = admin_client.put("/api/permissions", json={
        **current, "people": {"person_ana": {"profile": "simple"}}})
    assert saved.status_code == 200, saved.text
    ticked = admin_client.patch("/api/people/person_ana",
                                json={"entity_id": "person.ana", "kid": True})
    assert ticked.json()["profile"] == "simple"
    assert profile_of(admin_client, "person_ana") == "simple"


def test_the_kid_profile_on_the_permissions_page_ticks_kid(admin_client: AdminClient) -> None:
    current = admin_client.get("/api/permissions").json()["config"]
    saved = admin_client.put("/api/permissions", json={
        **current, "people": {"person_sam": {"profile": "kid"}}})
    assert saved.status_code == 200, saved.text
    ctx = admin_client.raw.app.state.ctx
    assert ctx.people.get("person_sam").kid is True

    current = admin_client.get("/api/permissions").json()["config"]
    saved = admin_client.put("/api/permissions", json={**current, "people": {}})
    assert saved.status_code == 200, saved.text
    assert ctx.people.get("person_sam").kid is False
