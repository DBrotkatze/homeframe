"""Leave-by for calendar events' endpoint (api/leave.py): whose a screen is sent."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from tests.conftest import AdminClient

TZ = timezone(timedelta(hours=-5))
NOW = datetime(2026, 11, 2, 8, 0, tzinfo=TZ)


def _leave(person: str, name: str) -> dict:
    at = NOW + timedelta(minutes=10)
    return {
        "key": f"leave-{name.lower()}-x", "person": person, "name": name, "event": "Dentist",
        "location": "9 Oak Ave", "start_ms": int((at + timedelta(minutes=25)).timestamp() * 1000),
        "at_ms": int(at.timestamp() * 1000), "minutes": 25, "source": "lookup", "stage": "ahead",
    }


def test_an_account_with_no_person_sees_only_those_sharing_everywhere(
    admin_client: AdminClient,
) -> None:
    from homeframe.leave.service import leave_of
    from homeframe.models.person import Person, PersonBrief

    ctx = admin_client.raw.app.state.ctx
    ctx.people.save(Person(id="person_sam", entity_id="person.sam", display_name="Sam",
                           brief=PersonBrief(everywhere=True)))
    ctx.people.save(Person(id="person_alex", entity_id="person.alex", display_name="Alex"))
    service = leave_of(ctx)
    service._now = lambda: NOW  # noqa: SLF001

    async def kept() -> list:
        return service.items

    service.refresh = kept  # the server's own clock must not redo them under the test
    service.items = [_leave("person.alex", "Alex"), _leave("person.sam", "Sam")]

    body = admin_client.get("/api/leave/here").json()
    # Restaged now: ten minutes to go is "soon".
    assert [(item["name"], item["stage"]) for item in body["leave"]] == [("Sam", "soon")]


def test_nothing_without_signing_in(admin_client: AdminClient) -> None:
    cookies = dict(admin_client.raw.cookies)
    admin_client.raw.cookies.clear()
    try:
        assert admin_client.raw.get("/api/leave/here").status_code in (401, 403)
    finally:
        admin_client.raw.cookies.update(cookies)


def test_the_admin_says_who_a_shared_calendar_is_for(admin_client: AdminClient) -> None:
    """Saved with the house's appearance (#365), and refused when it names no calendar."""
    current = admin_client.get("/api/appearance").json()
    assert current["calendar_goers"] == {}
    goers = {"calendar.house": {"who": "people", "people": ["person.sam"]}}
    saved = admin_client.put("/api/appearance", json={**current, "calendar_goers": goers})
    assert saved.status_code == 200, saved.text
    assert admin_client.get("/api/appearance").json()["calendar_goers"] == goers
    current = admin_client.get("/api/appearance").json()
    bad = admin_client.put("/api/appearance", json={
        **current, "calendar_goers": {"sensor.house": {"who": "everyone", "people": []}},
    })
    assert bad.status_code == 422
