"""Alerts while a TV is on another input (#340): detection, routing by level, and no
second alert while Homeframe is the picture (tv/other_input.py)."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from typing import Any

import pytest

from homeframe.core.errors import Invalid
from homeframe.messages import service as messages_service
from homeframe.tv import config as tv_config
from homeframe.tv import other_input as oi
from homeframe.tv.other_input import OtherInput, clean, picture, targets, urgent

SETTING = {
    "enabled": True,
    "entity": "media_player.living_room_tv",
    "attribute": "source",
    "values": ["PlayStation 5", "HDMI 2"],
    "match": "other",
    "notify": ["notify.living_room_tv"],
    "speaker": "assist_satellite.living_room",
    "tts": "",
    "flash": ["light.living_room"],
    "phones": ["person.sam"],
    "non_urgent": "hold",
}
DOORBELL = {"key": "doorbell-front", "kind": "doorbell", "title": "Someone is at the front door",
            "message": "Doorbell", "actions": []}
WASHER = {"key": "washer", "kind": "info", "title": "The washer is done", "message": "",
          "severity": "info", "actions": []}


def _mp(source: str, state: str = "on") -> dict[str, Any]:
    return {"entity_id": "media_player.living_room_tv", "state": state,
            "attributes": {"source": source}}


# --- detection ------------------------------------------------------------------------


def test_the_entity_saying_another_source_is_another_input() -> None:
    awake = {"awake": True, "home_visible": True}
    assert picture(SETTING, online=True, state=awake, set_on=True,
                   entity_state=_mp("PlayStation 5")) == "other"
    # Matched however the source is capitalized.
    assert picture(SETTING, online=True, state=awake, set_on=None,
                   entity_state=_mp("hdmi 2")) == "other"


def test_homeframes_own_input_with_the_app_awake_is_homeframe() -> None:
    awake = {"awake": True}
    assert picture(SETTING, online=True, state=awake, set_on=True,
                   entity_state=_mp("HDMI 1")) == "homeframe"
    # No entity at all: the app's word.
    plain = {**SETTING, "entity": ""}
    assert picture(plain, online=True, state=awake, set_on=None) == "homeframe"


def test_the_app_asleep_while_the_set_is_on_is_another_input() -> None:
    plain = {**SETTING, "entity": ""}
    assert picture(plain, online=True, state={"awake": False}, set_on=True) == "other"
    assert picture(plain, online=False, state={}, set_on=True) == "other"
    # Asleep, and nothing knows whether the set is on: nobody is told.
    assert picture(plain, online=False, state={}, set_on=None) == "unknown"


def test_a_set_that_is_off_is_off_whatever_the_input_says() -> None:
    assert picture(SETTING, online=False, state={}, set_on=False,
                   entity_state=_mp("PlayStation 5")) == "off"
    assert picture(SETTING, online=False, state={}, set_on=None,
                   entity_state=_mp("PlayStation 5", state="off")) == "off"


def test_match_homeframe_lists_homeframes_input_and_anything_else_is_another() -> None:
    # A Hue Sync Box's input select: Homeframe's box is input 1.
    sync = {**SETTING, "entity": "select.sync_box_hdmi_input", "attribute": "",
            "values": ["HDMI 1"], "match": "homeframe"}
    awake = {"awake": True}
    assert picture(sync, online=True, state=awake, set_on=None,
                   entity_state={"state": "HDMI 3"}) == "other"
    assert picture(sync, online=True, state=awake, set_on=None,
                   entity_state={"state": "HDMI 1"}) == "homeframe"
    # An entity Home Assistant does not know just now: the app decides.
    assert picture(sync, online=True, state=awake, set_on=None,
                   entity_state={"state": "unavailable"}) == "homeframe"


# --- the level ------------------------------------------------------------------------


def test_urgent_by_kind_or_severity() -> None:
    assert urgent(DOORBELL)
    assert urgent({"kind": "smoke"})
    assert urgent({"kind": "leak"})
    assert urgent({"kind": "info", "severity": "critical"})
    assert urgent({"kind": "info"}, "alert")
    assert not urgent(WASHER)
    assert not urgent({"kind": "info", "severity": "warn"})


def test_urgent_goes_everywhere_and_the_rest_as_chosen() -> None:
    assert targets(SETTING, True) == [
        ("notify", "notify.living_room_tv"), ("speaker", "assist_satellite.living_room"),
        ("flash", "light.living_room"), ("phone", "person.sam"),
    ]
    assert targets(SETTING, False) == []
    assert targets({**SETTING, "non_urgent": "phones"}, False) == [("phone", "person.sam")]
    assert targets({**SETTING, "non_urgent": "popup"}, False) == [
        ("notify", "notify.living_room_tv")]


# --- the setting ----------------------------------------------------------------------


def test_the_setting_is_checked_when_saved() -> None:
    saved = tv_config.merge({}, {"other_input": {**SETTING, "values": [" HDMI 2 ", "", "HDMI 2"]}})
    assert saved["other_input"]["values"] == ["HDMI 2"]
    assert tv_config.merge(saved, {"other_input": None}).get("other_input") is None
    with pytest.raises(Invalid):
        clean({**SETTING, "flash": ["switch.lamp"]})
    with pytest.raises(Invalid):
        clean({**SETTING, "non_urgent": "sometimes"})
    with pytest.raises(Invalid):
        clean({**SETTING, "speaker": "light.den"})
    with pytest.raises(Invalid):
        clean({**SETTING, "enabled": "yes"})


# --- sending --------------------------------------------------------------------------


class _Services:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict[str, Any], dict[str, Any] | None]] = []

    async def call(self, domain, service, *, service_data=None, target=None, caller=""):
        assert caller == oi.CALLER
        self.calls.append((domain, service, service_data or {}, target))
        return SimpleNamespace(ok=True, error=None)


class _Messages:
    def __init__(self) -> None:
        self.sent: list[dict[str, Any]] = []

    def send(self, **kwargs: Any) -> Any:
        self.sent.append(kwargs)
        return SimpleNamespace(id="m1")


def _router(monkeypatch, *, setting=SETTING, state=None, online=True, set_on=True,
            entity=None, notify_services=("living_room_tv",)):
    services = _Services()
    messages = _Messages()
    monkeypatch.setattr(messages_service, "messages_of", lambda ctx: messages)
    registry = SimpleNamespace(services={"notify": set(notify_services)},
                               get_entity=lambda eid: object() if eid == "notify.tv_pop" else None)
    ctx = SimpleNamespace(services=services, registry=registry, house=None)
    row = {"id": "living", "room": "living", "config": {"other_input": setting},
           "state": state if state is not None else {"awake": True}}

    async def entity_state(entity_id: str):
        return entity

    router = OtherInput(ctx, tv_row=lambda tv: row if tv == "living" else None,
                        online=lambda tv: online, set_on=lambda tv: set_on,
                        entity_state=entity_state)
    return router, services, messages


async def test_a_doorbell_on_another_input_reaches_every_fallback(monkeypatch) -> None:
    router, services, messages = _router(monkeypatch, entity=_mp("PlayStation 5"))
    told = await router.handle("living", DOORBELL)
    assert [k for k, _ in told] == ["notify", "speaker", "flash", "phone"]
    assert services.calls == [
        ("notify", "living_room_tv",
         {"title": "Someone is at the front door", "message": "Someone is at the front door"},
         None),
        ("assist_satellite", "announce", {"message": "Someone is at the front door"},
         {"entity_id": "assist_satellite.living_room"}),
        ("light", "turn_on", {"flash": "short"}, {"entity_id": "light.living_room"}),
    ]
    assert messages.sent[0]["person"] == "person.sam"
    assert messages.sent[0]["deliver"] == "phone"
    assert messages.sent[0]["urgent"] is True


async def test_no_second_alert_while_homeframe_is_the_picture(monkeypatch) -> None:
    router, services, messages = _router(monkeypatch, entity=_mp("HDMI 1"))
    assert await router.handle("living", DOORBELL) == []
    assert services.calls == [] and messages.sent == []


async def test_a_tv_without_the_setting_turned_on_sends_nothing(monkeypatch) -> None:
    router, services, _ = _router(monkeypatch, setting={**SETTING, "enabled": False},
                                  entity=_mp("PlayStation 5"))
    assert await router.handle("living", DOORBELL) == []
    assert services.calls == []


async def test_a_non_urgent_alert_is_held_or_goes_to_the_phones(monkeypatch) -> None:
    router, services, messages = _router(monkeypatch, entity=_mp("PlayStation 5"))
    assert await router.handle("living", WASHER) == []
    assert services.calls == [] and messages.sent == []

    router, services, messages = _router(monkeypatch, setting={**SETTING, "non_urgent": "phones"},
                                         entity=_mp("PlayStation 5"))
    assert await router.handle("living", WASHER) == [("phone", "person.sam")]
    assert services.calls == []
    assert messages.sent[0]["text"] == "The washer is done"
    assert messages.sent[0]["urgent"] is False


async def test_a_house_alerts_own_severity_counts(monkeypatch) -> None:
    router, services, _ = _router(monkeypatch, setting={**SETTING, "phones": []},
                                  entity=_mp("PlayStation 5"))
    house = SimpleNamespace(alerts={"garage": SimpleNamespace(severity="alert")})
    router._ctx.house = house  # noqa: SLF001
    told = await router.handle("living", {"key": "garage", "kind": "garage",
                                          "title": "Garage is open"})
    assert ("flash", "light.living_room") in told


async def test_each_target_hears_an_alert_once_until_it_clears(monkeypatch) -> None:
    router, services, _ = _router(monkeypatch, setting={**SETTING, "phones": []},
                                  entity=_mp("PlayStation 5"))
    await router.handle("living", DOORBELL)
    first = len(services.calls)
    # Sent again (a reconnect, its button added, its words-only twin): nothing new.
    await router.handle("living", DOORBELL)
    await router.handle("living", {**DOORBELL, "key": "doorbell-front-words"})
    assert len(services.calls) == first
    router.after_command("living", {"action": "clear_alert",
                                    "data": {"key": "doorbell-front"}}, True)
    await router.handle("living", DOORBELL)
    assert len(services.calls) == 2 * first


async def test_a_notify_entity_is_sent_a_message(monkeypatch) -> None:
    router, services, _ = _router(
        monkeypatch, setting={**SETTING, "notify": ["notify.tv_pop"], "speaker": "",
                              "flash": [], "phones": []},
        entity=_mp("PlayStation 5"), notify_services=())
    await router.handle("living", DOORBELL)
    assert services.calls == [("notify", "send_message",
                               {"title": "Someone is at the front door",
                                "message": "Someone is at the front door"},
                               {"entity_id": "notify.tv_pop"})]


async def test_the_hubs_show_alert_is_what_starts_it(monkeypatch) -> None:
    router, services, _ = _router(monkeypatch, setting={**SETTING, "phones": []},
                                  entity=_mp("PlayStation 5"))
    router.after_command("living", {"type": "command", "action": "show_alert",
                                    "data": DOORBELL}, True)
    router.after_command("living", {"type": "command", "action": "go_home", "data": {}}, True)
    for _ in range(5):
        await asyncio.sleep(0)
    assert [s["kind"] for s in router.sent] == ["notify", "speaker", "flash"]


def test_a_ring_reaches_the_tvs_its_chip_was_not_sent_to(monkeypatch) -> None:
    """A doorbell's chip goes only to TVs whose app is connected; the others (asleep while
    a console plays) are handed to their fallbacks, less a sleeping room's."""
    from homeframe.messages import world
    from homeframe.moments import doorbell

    monkeypatch.setattr(world, "tv_rows", lambda: [
        {"id": "living", "room": "living"}, {"id": "den", "room": "den"},
        {"id": "bed", "room": "bed"}])
    monkeypatch.setattr(world, "room_asleep", lambda ctx, room: room == "bed")
    seen: list[str] = []
    router = SimpleNamespace(consider=lambda tv, chip: seen.append(tv))
    moment = SimpleNamespace(_ctx=SimpleNamespace(tv_other_input=router))
    doorbell.DoorbellMoment._other_input(moment, DOORBELL, {"den"})  # type: ignore[arg-type]
    assert seen == ["living"]
