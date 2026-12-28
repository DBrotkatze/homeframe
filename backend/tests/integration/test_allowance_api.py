"""Screen time over HTTP (#344, api/allowance.py): the admin sets a kid's
daily TV minutes and the TVs that ask "Who's watching?", a reward that grants
minutes is spent on a wall, and the chart shows the time. A made-up family.
"""

from __future__ import annotations

import pytest

from homeframe.api import chores as chores_api
from homeframe.auth.csrf import CSRF_COOKIE_NAME, CSRF_HEADER_NAME
from tests.conftest import AdminClient, without_session

PIN = "4826"
CSRF = "test-csrf-value"


@pytest.fixture(autouse=True)
def fresh_pin_limiter(monkeypatch):
    monkeypatch.setattr(chores_api, "PIN_LIMITER", chores_api.RateLimiter(5, 300))


@pytest.fixture
def ctx(admin_client: AdminClient):
    return admin_client.raw.app.state.ctx


@pytest.fixture
def kid(admin_client: AdminClient) -> str:
    made = admin_client.post("/api/chores/profiles", json={"name": "Robin"})
    assert made.status_code == 201, made.text
    return made.json()["id"]


def rule(kid: str, **kw) -> dict:
    return {"person": kid, "kind": "tv", "daily_minutes": 45, **kw}


def test_the_admin_sets_daily_minutes_and_reads_the_day(admin_client, kid) -> None:
    put = admin_client.put(f"/api/allowance/rules/{kid}/tv", json=rule(kid, chores_first=True))
    assert put.status_code == 200, put.text
    got = admin_client.get("/api/allowance").json()
    assert got["kinds"] == ["tv", "console", "internet"]
    assert got["allowances"][0]["chores_first"] is True
    assert got["today"][kid]["tv"]["left"] == 45
    more = admin_client.post(f"/api/allowance/rules/{kid}/tv/adjust",
                             json={"minutes": 15, "note": "Sick day"})
    assert more.status_code == 200 and more.json()["allowed"] == 60
    assert admin_client.get(f"/api/allowance/ledger?person={kid}").json()[0]["label"] == "Sick day"
    assert admin_client.delete(f"/api/allowance/rules/{kid}/tv").status_code == 200
    assert admin_client.delete(f"/api/allowance/rules/{kid}/tv").status_code == 404


def test_the_address_and_the_body_must_agree_and_the_person_exist(admin_client, kid) -> None:
    assert admin_client.put(f"/api/allowance/rules/{kid}/console",
                            json=rule(kid)).status_code == 422
    assert admin_client.put("/api/allowance/rules/local_nobody/tv",
                            json=rule("local_nobody")).status_code == 422
    assert admin_client.put(f"/api/allowance/rules/{kid}/tv",
                            json=rule(kid, daily_minutes=2000)).status_code == 422


def test_the_tv_rules_save_and_check_their_apps(admin_client, kid) -> None:
    saved = admin_client.put("/api/allowance/tv", json={
        "tvs": ["den"], "apps": {kid: {"blocked": ["com.example.chat"], "free": []}}})
    assert saved.status_code == 200, saved.text
    assert admin_client.get("/api/allowance").json()["tv"]["tvs"] == ["den"]
    assert admin_client.put("/api/allowance/tv", json={
        "tvs": [], "apps": {kid: {"blocked": ["not a package"]}}}).status_code == 422
    assert admin_client.put("/api/allowance/options", json={"warn_minutes": 10}).json() == {
        "warn_minutes": 10}


def test_only_the_admin_sees_screen_time(admin_client) -> None:
    with without_session(admin_client) as raw:
        assert raw.get("/api/allowance").status_code in (401, 403)


def test_a_reward_bought_on_a_wall_adds_tv_time_to_the_chart(admin_client, ctx, kid) -> None:
    ctx.users.set_pin(ctx.users.get("admin"), PIN)
    admin_client.put(f"/api/allowance/rules/{kid}/tv", json=rule(kid, daily_minutes=30))
    assert admin_client.put("/api/chores/setup/chores/dishes", json={
        "id": "dishes", "name": "Dishes", "assignee": kid, "points": 5}).status_code == 200
    reward = admin_client.put("/api/chores/setup/rewards/tv30", json={
        "id": "tv30", "name": "30 minutes of TV", "cost": 5,
        "grants": {"kind": "tv", "minutes": 30}})
    assert reward.status_code == 200, reward.text
    admin_client.post("/api/panels", json={"id": "kitchen", "name": "Kitchen"})
    token = admin_client.post("/api/panels/kitchen/token").json()["token"]
    with without_session(admin_client) as raw:
        raw.cookies.set(CSRF_COOKIE_NAME, CSRF)
        headers = {"X-Panel-Token": token, CSRF_HEADER_NAME: CSRF}
        raw.post("/api/chores/dishes/done", json={"done": True}, headers=headers)
        spent = raw.post("/api/chores/rewards/tv30/redeem", json={"person": kid, "pin": PIN},
                         headers=headers)
        assert spent.status_code == 200, spent.text
        robin = next(p for p in spent.json()["people"] if p["id"] == kid)
        assert robin["allowances"]["tv"]["allowed"] == 60
        assert robin["allowances"]["tv"]["left"] == 60
