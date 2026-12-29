"""Alerts on another input, the admin's side (#363): the pop-up's picker lists notify
entities and notify actions, and Try it sends a short test (admin only, audited,
rate-limited). Nothing reaches Home Assistant: the router is stubbed."""

from __future__ import annotations

import json
from types import SimpleNamespace
from typing import Any

import pytest

from homeframe.tv import admin as tv_admin
from homeframe.tv import tvs

SETTING = {"enabled": False, "notify": ["notify.living_room_tv"], "speaker": "",
           "flash": ["light.den"], "phones": []}


@pytest.fixture(autouse=True)
def tv_data(tmp_path, monkeypatch):
    monkeypatch.setenv("HOMEFRAME_TV_DATA", str(tmp_path / "tv"))
    monkeypatch.setenv("HOMEFRAME_TV_BUNDLED", str(tmp_path / "bundled"))
    (tmp_path / "bundled").mkdir()
    # A fresh limiter per test.
    monkeypatch.setattr(tv_admin, "TRY_LIMITER", type(tv_admin.TRY_LIMITER)(3, 60))


def _office(admin) -> None:
    assert admin.post("/api/tv-hub/tvs",
                      json={"id": "office", "room": "office", "name": "Office"}).status_code == 200


def test_the_picker_lists_notify_entities_and_actions(admin_client, monkeypatch) -> None:
    async def entities(domains: set[str]) -> list[dict[str, Any]]:
        assert domains == {"notify"}
        return [{"entity_id": "notify.kitchen_display", "name": "Kitchen display",
                 "state": "unknown"}]

    monkeypatch.setattr(tvs, "ha_entities", entities)
    ctx = admin_client.raw.app.state.ctx
    monkeypatch.setattr(ctx, "registry", SimpleNamespace(services={
        "notify": frozenset({"send_message", "living_room_tv", "mobile_app_pixel"})}),
        raising=False)
    found = admin_client.get("/api/tv-hub/ha/notify-targets").json()
    assert found == [
        {"id": "notify.kitchen_display", "name": "Kitchen display", "kind": "entity"},
        {"id": "notify.living_room_tv", "name": "living_room_tv", "kind": "action"},
        {"id": "notify.mobile_app_pixel", "name": "mobile_app_pixel", "kind": "action"},
    ]


def test_try_it_sends_audits_and_is_rate_limited(admin_client, monkeypatch) -> None:
    _office(admin_client)
    tried: list[tuple[str, dict[str, Any]]] = []

    async def try_it(tv_id: str, setting: dict[str, Any]) -> list[dict[str, Any]]:
        tried.append((tv_id, setting))
        return [{"kind": "notify", "target": "notify.living_room_tv", "ok": True},
                {"kind": "flash", "target": "light.den", "ok": False}]

    ctx = admin_client.raw.app.state.ctx
    monkeypatch.setattr(ctx, "tv_other_input", SimpleNamespace(try_it=try_it), raising=False)
    url = "/api/tv-hub/tvs/office/other-input/try"
    # The setting as the editor has it, before it is saved or turned on.
    got = admin_client.post(url, json={"other_input": SETTING})
    assert got.status_code == 200, got.text
    assert got.json() == {"ok": True, "results": [
        {"kind": "notify", "target": "notify.living_room_tv", "ok": True},
        {"kind": "flash", "target": "light.den", "ok": False}]}
    assert tried[0][0] == "office" and tried[0][1]["flash"] == ["light.den"]
    audit = [json.loads(line) for line in
             (ctx.settings.data_dir / "audit.jsonl").read_text().splitlines()]
    entry = next(e for e in audit if e["action"] == "tv.other_input.try")
    assert entry["target"] == "office"
    assert entry["detail"] == {"targets": ["notify:notify.living_room_tv", "flash:light.den"],
                               "reached": 1}
    # Three a minute.
    assert admin_client.post(url, json={"other_input": SETTING}).status_code == 200
    assert admin_client.post(url, json={"other_input": SETTING}).status_code == 200
    refused = admin_client.post(url, json={"other_input": SETTING})
    assert refused.status_code == 429 and refused.headers.get("retry-after")
    assert len(tried) == 3


def test_try_it_needs_targets_and_a_known_tv(admin_client, monkeypatch) -> None:
    _office(admin_client)
    ctx = admin_client.raw.app.state.ctx

    async def try_it(tv_id: str, setting: dict[str, Any]) -> list[dict[str, Any]]:
        raise AssertionError("nothing to try")

    monkeypatch.setattr(ctx, "tv_other_input", SimpleNamespace(try_it=try_it), raising=False)
    # Nothing saved and nothing sent: no targets.
    assert admin_client.post("/api/tv-hub/tvs/office/other-input/try",
                             json={}).status_code == 400
    assert admin_client.post("/api/tv-hub/tvs/office/other-input/try",
                             json={"other_input": {"flash": ["switch.lamp"]}}).status_code == 422
    assert admin_client.post("/api/tv-hub/tvs/nope/other-input/try",
                             json={"other_input": SETTING}).status_code == 404
