"""Larger text (models/text_size.py): a screen's step and a person's, saved
through the admin, sent with `hello`, and reloading the screens they change.
Made-up screens and people throughout."""

from __future__ import annotations

import re
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace

from homeframe.api.panel_ws.hello import HelloMixin
from homeframe.models.person import Person
from homeframe.models.text_size import TEXT_SCALES
from homeframe.rules.presence import viewer_key
from tests.conftest import AdminClient

RUNTIME = Path(__file__).resolve().parents[3] / "frontend" / "src" / "runtime" / "text-size.js"


def test_a_screen_saves_its_text_size_and_reloads(
    admin_client: AdminClient, app, monkeypatch
) -> None:
    admin_client.post("/api/panels", json={"id": "hall", "name": "Hallway"})
    reloaded: list[str] = []
    steps: list[dict] = []
    monkeypatch.setattr(
        app.state.ctx.directives, "reload",
        lambda panel_id, text_size=None, by=None: (
            reloaded.append(panel_id) or steps.append(text_size) or 0
        ),
    )
    # A new screen follows the house's (#368).
    assert admin_client.get("/api/panels/hall").json()["text_size"] is None
    saved = admin_client.patch("/api/panels/hall", json={"text_size": "larger"})
    assert saved.status_code == 200, saved.text
    assert saved.json()["text_size"] == "larger"
    assert reloaded == ["hall"]
    # The new step rides with the reload, for the page's cache (no old-size first paint).
    assert steps == [{"screen": "larger"}]
    # The same step again moves nothing, so nothing reloads.
    admin_client.patch("/api/panels/hall", json={"text_size": "larger"})
    assert reloaded == ["hall"]
    assert admin_client.patch("/api/panels/hall", json={"text_size": "huge"}).status_code == 422


def test_a_person_saves_their_own_and_clears_it(admin_client: AdminClient) -> None:
    saved = admin_client.patch(
        "/api/people/person_robin", json={"entity_id": "person.robin", "text_size": "large"}
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["text_size"] == "large"
    cleared = admin_client.patch("/api/people/person_robin", json={"text_size": ""})
    assert cleared.json()["text_size"] is None
    refused = admin_client.patch("/api/people/person_robin", json={"text_size": "tiny"})
    assert refused.status_code == 422


class _Hello(HelloMixin):
    def __init__(self, ctx, panel_id=None, viewer_user=None) -> None:
        self._ctx = ctx
        self._panel_id = panel_id
        self._viewer_user = viewer_user


def _ctx(*, panel_step="standard", person_step=None):
    panel = SimpleNamespace(text_size=panel_step)
    person = Person(id="person_robin", entity_id="person.robin", text_size=person_step)
    account = SimpleNamespace(id="robin", person_entity_id="person.robin")
    return SimpleNamespace(
        panels=SimpleNamespace(get=lambda pid: panel if pid == "hall" else None),
        people=SimpleNamespace(get=lambda pid: person if pid == "person_robin" else None),
        users=SimpleNamespace(get=lambda uid: account if uid == "robin" else None),
    )


def test_hello_says_the_screens_step_and_the_viewers_own() -> None:
    hall = _Hello(_ctx(panel_step="large"), panel_id="hall")
    assert hall._text_size() == {"screen": "large", "person": None}
    # A signed-in phone: no panel, so the screen is standard; the person's own rides beside it.
    assert _Hello(_ctx(person_step="larger"), viewer_user="robin")._text_size() == {
        "screen": "standard", "person": "larger"}
    # Somebody nobody knows, or an account with no person: the screen's alone.
    assert _Hello(_ctx(person_step="larger"), viewer_user="nobody")._text_size()["person"] is None


def test_the_runtime_uses_the_same_multipliers() -> None:
    said = re.search(r"TEXT_SCALES = Object\.freeze\(\{([^}]*)\}\)", RUNTIME.read_text())
    assert said, "text-size.js TEXT_SCALES not found"
    runtime = {k: float(v) for k, v in re.findall(r"(\w+): ([0-9.]+)", said.group(1))}
    assert runtime == TEXT_SCALES


def test_a_persons_change_reloads_their_signed_in_screens(
    admin_client: AdminClient, app, monkeypatch
) -> None:
    ctx = app.state.ctx
    account = replace(ctx.users.get(ctx.users.list_ids()[0]), person_entity_id="person.robin")
    ctx.users.save(account)
    reloaded: list[tuple] = []
    monkeypatch.setattr(
        ctx.directives, "reload",
        lambda key, text_size=None, by=None: reloaded.append((key, text_size)) or 0,
    )
    admin_client.patch(
        "/api/people/person_robin", json={"entity_id": "person.robin", "text_size": "larger"}
    )
    assert reloaded == [(viewer_key(account.id), {"person": "larger"})]


def test_the_reload_directive_carries_the_step() -> None:
    from homeframe.core.directives import DirectiveBus

    bus = DirectiveBus()
    got: list[dict] = []
    bus.subscribe("hall", got.append, kind="browser")
    bus.reload("hall", text_size={"screen": "large"})
    bus.reload("hall")
    assert got == [{"type": "reload", "text_size": {"screen": "large"}}, {"type": "reload"}]


def test_a_screen_follows_the_houses_step_unless_it_has_its_own() -> None:
    # #358: one text size for the whole house; #368: a screen's own, smaller or larger.
    from homeframe.models.appearance import Appearance

    def hello(panel_step: str | None, house: str) -> dict:
        ctx = _ctx(panel_step=panel_step)
        ctx.appearance = SimpleNamespace(get=lambda: Appearance(text_size=house))
        return _Hello(ctx, panel_id="hall")._text_size()

    assert hello(None, "large")["screen"] == "large"
    assert hello(None, "standard")["screen"] == "standard"
    # A screen set larger than the house keeps its own, and so does one set smaller.
    assert hello("larger", "large")["screen"] == "larger"
    assert hello("standard", "larger")["screen"] == "standard"
    assert hello("large", "larger")["screen"] == "large"


def test_a_screen_set_smaller_than_the_house_and_back_to_the_houses(
    admin_client: AdminClient, app, monkeypatch
) -> None:
    admin_client.post("/api/panels", json={"id": "hall", "name": "Hallway"})
    current = admin_client.get("/api/appearance").json()
    admin_client.put("/api/appearance", json={**current, "text_size": "larger"})
    steps: list[dict] = []
    monkeypatch.setattr(
        app.state.ctx.directives, "reload",
        lambda panel_id, text_size=None, by=None: steps.append(text_size) or 0,
    )
    smaller = admin_client.patch("/api/panels/hall", json={"text_size": "standard"})
    assert smaller.status_code == 200, smaller.text
    assert smaller.json()["text_size"] == "standard"
    # Kept as its own: a reread does not fold it back into the house's.
    assert app.state.ctx.panels.get("hall").text_size == "standard"
    back = admin_client.patch("/api/panels/hall", json={"text_size": "house"})
    assert back.json()["text_size"] is None
    assert steps == [{"screen": "standard"}, {"screen": "larger"}]


def test_an_older_record_s_standard_was_the_houses() -> None:
    # Before #368 "standard" meant "at least the house's": it goes on following it.
    from homeframe.models.panel import Panel

    old = {"id": "hall", "name": "Hallway", "text_size": "standard"}
    assert Panel.model_validate(old).text_size is None
    assert Panel.model_validate({**old, "text_size": "large"}).text_size == "large"
    kept = Panel.model_validate({**old, "text_size_null_is_house": True})
    assert kept.text_size == "standard"
    assert Panel.model_validate(kept.to_record()).text_size == "standard"


def test_the_house_saves_its_text_size(admin_client: AdminClient) -> None:
    current = admin_client.get("/api/appearance").json()
    assert current["text_size"] == "standard"
    saved = admin_client.put("/api/appearance", json={**current, "text_size": "large"})
    assert saved.status_code == 200, saved.text
    assert admin_client.get("/api/appearance").json()["text_size"] == "large"
