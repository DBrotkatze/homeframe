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


# --- while it is still up (#363) -------------------------------------------------------


class _Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def _kept_router(monkeypatch, **kwargs):
    """A router whose entity's answer, clock and hub can be changed as a test goes."""
    services = _Services()
    messages = _Messages()
    monkeypatch.setattr(messages_service, "messages_of", lambda ctx: messages)
    registry = SimpleNamespace(services={"notify": {"living_room_tv"}}, get_entity=lambda e: None)
    ctx = SimpleNamespace(services=services, registry=registry, house=None)
    setting = kwargs.pop("setting", {**SETTING, "phones": []})
    row = {"id": "living", "room": "living", "name": "Living room",
           "config": {"other_input": setting}, "state": {"awake": True}}
    now = {"entity": _mp("HDMI 1")}
    clock = _Clock()
    to_tv: list[tuple[str, dict[str, Any]]] = []

    async def entity_state(entity_id: str):
        return now["entity"]

    async def send_tv(tv_id: str, message: dict[str, Any]) -> bool:
        to_tv.append((tv_id, message))
        return True

    router = OtherInput(ctx, clock=clock, tv_row=lambda tv: row if tv == "living" else None,
                        online=lambda tv: True, set_on=lambda tv: True,
                        entity_state=entity_state, send_tv=send_tv)
    return SimpleNamespace(router=router, services=services, now=now, clock=clock,
                           to_tv=to_tv, row=row, ctx=ctx)


async def _settle() -> None:
    for _ in range(5):
        await asyncio.sleep(0)


async def test_an_alert_up_when_the_tv_switches_to_a_console_still_goes_on(monkeypatch) -> None:
    t = _kept_router(monkeypatch)
    t.router.after_command("living", {"type": "command", "action": "show_alert",
                                      "data": {**DOORBELL, "seconds": 120}}, True)
    await _settle()
    assert t.services.calls == []  # Homeframe is the picture: its chip is enough
    # Thirty seconds later the TV is on the PlayStation, the doorbell still up.
    t.clock.now += 30
    t.now["entity"] = _mp("PlayStation 5")
    assert await t.router.recheck() is False  # sent on: nothing left to look at
    assert [s["kind"] for s in t.router.sent] == ["notify", "speaker", "flash"]
    # Once: looked at again, nothing more.
    await t.router.recheck()
    assert len(t.router.sent) == 3
    t.router.close()


async def test_an_alert_gone_or_cleared_is_not_sent_on_later(monkeypatch) -> None:
    t = _kept_router(monkeypatch)
    t.router.after_command("living", {"type": "command", "action": "show_alert",
                                      "data": {**DOORBELL, "seconds": 120}}, True)
    t.router.after_command("living", {"type": "command", "action": "show_alert",
                                      "data": {**DOORBELL, "key": "smoke", "kind": "smoke",
                                               "title": "Smoke in the kitchen"}}, True)
    await _settle()
    t.router.after_command("living", {"type": "command", "action": "clear_alert",
                                      "data": {"key": "smoke"}}, True)
    # The ring's two minutes are over by the time the console is on.
    t.clock.now += 121
    t.now["entity"] = _mp("PlayStation 5")
    assert await t.router.recheck() is False
    assert t.router.sent == []
    t.router.close()


async def test_a_chip_missed_while_offline_is_sent_again_on_hello(monkeypatch) -> None:
    t = _kept_router(monkeypatch)
    washer = {**WASHER, "seconds": 300}
    # The app was offline: the hub could not deliver either.
    t.router.after_command("living", {"type": "command", "action": "show_alert",
                                      "data": washer}, False)
    t.router.after_command("living", {"type": "command", "action": "show_alert",
                                      "data": {**WASHER, "key": "dryer"}}, False)
    t.router.after_command("living", {"type": "command", "action": "clear_alert",
                                      "data": {"key": "dryer"}}, False)
    await _settle()
    t.clock.now += 100
    assert await t.router.hello("living") == ["washer"]
    (tv, message), = t.to_tv
    assert tv == "living" and message["action"] == "show_alert"
    # On its home screen, not over what plays, for the time it has left.
    assert message["data"]["resend"] is True
    assert message["data"]["seconds"] == 200
    # Once: the next hello has nothing for it.
    assert await t.router.hello("living") == []
    t.router.close()


async def test_a_delivered_chip_or_a_tv_without_the_setting_gets_no_resend(monkeypatch) -> None:
    t = _kept_router(monkeypatch)
    t.router.after_command("living", {"type": "command", "action": "show_alert",
                                      "data": WASHER}, True)
    await _settle()
    assert await t.router.hello("living") == []
    off = _kept_router(monkeypatch, setting={**SETTING, "enabled": False})
    off.router.after_command("living", {"type": "command", "action": "show_alert",
                                        "data": WASHER}, False)
    await _settle()
    assert await off.router.hello("living") == []
    assert t.to_tv == [] and off.to_tv == []
    t.router.close()
    off.router.close()


async def test_an_alert_rules_chip_is_left_to_its_own_resend(monkeypatch) -> None:
    t = _kept_router(monkeypatch)
    t.ctx.alert_watcher = SimpleNamespace(tv_chips=lambda: [
        {"action": "show_alert", "data": {"key": "garage", "kind": "garage"}}])
    t.router.after_command("living", {"type": "command", "action": "show_alert",
                                      "data": {"key": "garage", "kind": "garage",
                                               "title": "Garage is open"}}, False)
    await _settle()
    assert await t.router.hello("living") == []
    assert t.to_tv == []
    t.router.close()


# --- the TV's language (#363) ----------------------------------------------------------

RING = {"key": "doorbell-front", "kind": "doorbell", "title": "Someone is at the front door",
        "message": "Doorbell", "actions": [],
        "door": {"place": "the front door", "test": False, "name": "Haustür", "lang": "de"}}


def test_a_ring_is_said_in_the_tvs_language() -> None:
    assert oi.words_of(RING, "en") == ("Someone is at the front door",) * 2
    # German, and the house wrote the door's name in German: its own name.
    assert oi.words_of(RING, "de") == ("Haustür: Jemand ist da",) * 2
    # Arabic, the name not Arabic: the hub's English place, in the Arabic sentence.
    assert oi.words_of(RING, "ar")[0] == "شخص ما عند the front door"
    arabic = {**RING, "door": {**RING["door"], "name": "الباب الأمامي", "lang": "en"}}
    assert oi.words_of(arabic, "ar")[0] == "شخص ما عند الباب الأمامي"
    test = {**RING, "door": {**RING["door"], "test": True}}
    assert oi.words_of(test, "de")[0] == "Test: Haustür: Jemand ist da"
    # A language with no words of its own yet: English.
    assert oi.words_of(RING, "fr")[0] == "Someone is at the front door"
    # What the household wrote is said as written.
    assert oi.words_of(WASHER, "de") == ("The washer is done", "The washer is done")


async def test_the_pop_up_and_the_speaker_use_the_tvs_language(monkeypatch) -> None:
    router, services, _ = _router(
        monkeypatch, setting={**SETTING, "speaker": "media_player.kitchen", "tts": "tts.piper",
                              "flash": [], "phones": []},
        entity=_mp("PlayStation 5"))
    router._ctx.appearance = SimpleNamespace(  # noqa: SLF001
        get=lambda: SimpleNamespace(locale="de-DE"))
    from homeframe.moments import doorbell

    monkeypatch.setattr(doorbell, "tts_for", lambda ctx, chosen: chosen)
    await router.handle("living", RING)
    assert services.calls == [
        ("notify", "living_room_tv",
         {"title": "Haustür: Jemand ist da", "message": "Haustür: Jemand ist da"}, None),
        ("tts", "speak", {"media_player_entity_id": "media_player.kitchen",
                          "message": "Haustür: Jemand ist da", "language": "de"},
         {"entity_id": "tts.piper"}),
    ]


async def test_an_engine_without_the_language_says_it_in_its_own() -> None:
    from homeframe.moments import doorbell

    calls: list[dict[str, Any]] = []

    class Services:
        async def call(self, domain, service, *, service_data=None, target=None, caller=""):
            calls.append(service_data)
            return SimpleNamespace(ok="language" not in service_data, error="no such language")

    ctx = SimpleNamespace(services=Services())
    said = await doorbell.speak(ctx, "media_player.kitchen", "tts.piper", "Hallo", caller="t",
                                what="t", tts=lambda chosen: chosen, language="de")
    assert said is None
    assert [c.get("language") for c in calls] == ["de", None]


# --- Try it (#363) ----------------------------------------------------------------------


async def test_try_it_reaches_every_target_whatever_the_tv_shows(monkeypatch) -> None:
    # Homeframe is the picture, and the same test twice: each target still hears it.
    router, services, messages = _router(monkeypatch, entity=_mp("HDMI 1"))
    for _ in range(2):
        out = await router.try_it("living", SETTING)
    assert [(o["kind"], o["ok"]) for o in out] == [
        ("notify", True), ("speaker", True), ("flash", True), ("phone", True)]
    assert len(services.calls) == 6 and len(messages.sent) == 2
    assert services.calls[0][2]["title"] == "Homeframe test"
    assert "shows another input" in services.calls[0][2]["message"]
    assert messages.sent[0]["urgent"] is False
    assert router.sent == []  # no alert was sent on
