"""The guests' Wi-Fi card (#351, moments/wifi.py): which screens show it, who
sees the password in words, and a password read from Home Assistant."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest

from homeframe.moments import settings as moment_settings
from homeframe.moments import wifi


class Secrets(dict):
    def set(self, key, value):
        self[key] = value

    def has(self, key):
        return key in self

    def delete(self, key):
        self.pop(key, None)


class States:
    """Home Assistant's states as the server holds them: an entity nothing
    holds arrives only once it is acquired."""

    def __init__(self, held: dict, arriving: dict | None = None) -> None:
        self.held = dict(held)
        self.arriving = dict(arriving or {})
        self.acquired: list[list[str]] = []
        self.released: list[list[str]] = []

    def get(self, entity_id):
        return self.held.get(entity_id)

    async def acquire(self, ids):
        self.acquired.append(list(ids))
        for entity_id in ids:
            if entity_id in self.arriving:
                self.held[entity_id] = self.arriving[entity_id]

    async def release(self, ids):
        self.released.append(list(ids))


class Permissions:
    def __init__(self, profiles: dict[str, str]) -> None:
        self.profiles = profiles

    def screen_policies(self, key):
        profile = self.profiles.get(key)
        return [SimpleNamespace(profile=profile, ended=False)] if profile else []


@pytest.fixture
def house(monkeypatch):
    ctx = SimpleNamespace(secrets=Secrets(), states=States({}),
                          permissions=Permissions({"panel:guest": "guest", "panel:kid": "kid",
                                                   "panel:simple": "simple", "tv:den": "guest",
                                                   "tv:kids": "kid"}))
    moment_settings.set_wifi(ctx, "Visitors", "typed-in-42", "WPA")
    kept = {"settings": wifi.WifiSettings(screens=["kitchen", "kid", "simple"])}
    monkeypatch.setattr(wifi, "feature_on", lambda _ctx: True)
    monkeypatch.setattr(wifi, "load", lambda _ctx: kept["settings"])
    monkeypatch.setattr(moment_settings, "load", lambda _ctx: moment_settings.MomentSettings())
    return ctx, kept


def test_only_the_screens_it_is_for_show_it(house) -> None:
    ctx, kept = house
    assert wifi.view_for_screen(ctx, "kitchen") == wifi.View(words=True)
    assert wifi.view_for_screen(ctx, "simple") == wifi.View(words=True)
    # A Guest screen has it without being picked; a Kid's, picked, the code only.
    assert wifi.view_for_screen(ctx, "guest") == wifi.View(words=False)
    assert wifi.view_for_screen(ctx, "kid") == wifi.View(words=False)
    # Never picked (the porch): nothing.
    assert wifi.view_for_screen(ctx, "porch") is None
    assert wifi.view_for_screen(ctx, None) is None
    kept["settings"] = wifi.WifiSettings(screens=["kid"], words="everyone")
    assert wifi.view_for_screen(ctx, "kid") == wifi.View(words=True)


def test_the_guest_card_carries_the_password_only_in_its_code(house) -> None:
    ctx, _ = house
    card = asyncio.run(wifi.card_for_screen(ctx, "guest"))
    assert card == {"ssid": "Visitors", "security": "WPA", "words": False,
                    "qr": "WIFI:T:WPA;S:Visitors;P:typed-in-42;;"}
    kitchen = asyncio.run(wifi.card_for_screen(ctx, "kitchen"))
    assert kitchen["password"] == "typed-in-42" and kitchen["words"] is True


def test_a_rotating_password_comes_from_its_entity(house) -> None:
    ctx, kept = house
    kept["settings"] = wifi.WifiSettings(screens=["kitchen"], source_entity="input_text.guest_pw")
    # Nothing on a screen holds it: acquired for the read, then let go.
    ctx.states = States({}, {"input_text.guest_pw": {"state": "today;s-pass"}})
    card = asyncio.run(wifi.card_for_screen(ctx, "kitchen"))
    assert card["password"] == "today;s-pass"
    assert card["qr"] == r"WIFI:T:WPA;S:Visitors;P:today\;s-pass;;"
    assert ctx.states.acquired == [["input_text.guest_pw"]] == ctx.states.released
    # The entity has no value: the typed one stands in.
    ctx.states = States({"input_text.guest_pw": {"state": "unavailable"}})
    assert asyncio.run(wifi.card_for_screen(ctx, "kitchen"))["password"] == "typed-in-42"
    # No typed one either: no card rather than a code that cannot join.
    moment_settings.set_wifi(ctx, "Visitors", "", "WPA")
    assert asyncio.run(wifi.card_for_screen(ctx, "kitchen")) is None


def test_an_open_network_needs_no_password(house) -> None:
    ctx, _ = house
    moment_settings.set_wifi(ctx, "Cafe", "", "nopass")
    card = asyncio.run(wifi.card_for_screen(ctx, "kitchen"))
    assert card == {"ssid": "Cafe", "security": "nopass", "words": True,
                    # "Cafe" is all hex digits: quoted, so it is read as the name (#370)
                    "qr": 'WIFI:T:nopass;S:"Cafe";;'}


def test_the_settings_refuse_what_cannot_be_a_password_or_a_screen() -> None:
    with pytest.raises(ValueError):
        wifi.WifiSettings(source_entity="light.kitchen")
    with pytest.raises(ValueError):
        wifi.WifiSettings(screens=["../porch"])
    ok = wifi.WifiSettings(screens=[" kitchen ", "kitchen"], source_entity="sensor.guest_wlan")
    assert ok.screens == ["kitchen"] and ok.source_entity == "sensor.guest_wlan"


@pytest.mark.parametrize(("ssid", "password", "text"), [
    ('My "Home"', "a,b:c", r'WIFI:T:WPA;S:My \"Home\";P:a\,b\:c;;'),
    ("Café 5G", "pässwörd", "WIFI:T:WPA;S:Café 5G;P:pässwörd;;"),
    # All hex digits: quoted, so a phone reads the name and not the bytes 0xCA 0xFE (#370);
    # a digits-only password is left as it is (Android takes it as a passphrase already).
    ("CAFE", "12345678", 'WIFI:T:WPA;S:"CAFE";P:12345678;;'),
    ("0123abcd", "x;y", r'WIFI:T:WPA;S:"0123abcd";P:x\;y;;'),
    ("CAFE 5G", "p", "WIFI:T:WPA;S:CAFE 5G;P:p;;"),
])
def test_the_code_escapes_what_the_format_reserves(ssid, password, text) -> None:
    details = {"ssid": ssid, "password": password, "security": "WPA"}
    assert moment_settings.wifi_qr_text(details) == text


def test_a_hidden_network_says_so_in_its_code(house) -> None:
    ctx, kept = house
    kept["settings"] = wifi.WifiSettings(screens=["kitchen"], hidden=True)
    card = asyncio.run(wifi.card_for_screen(ctx, "kitchen"))
    assert card["qr"] == "WIFI:T:WPA;S:Visitors;P:typed-in-42;H:true;;"
    assert card["hidden"] is True
    details = {"ssid": "Corner shop", "password": "", "security": "nopass", "hidden": True}
    assert moment_settings.wifi_qr_text(details) == "WIFI:T:nopass;S:Corner shop;H:true;;"


def test_only_the_tvs_it_is_for_show_it(house) -> None:
    ctx, kept = house
    kept["settings"] = wifi.WifiSettings(screens=["kitchen"], tvs=["office", "kids"])
    # A TV the admin ticked, with no profile: the words too.
    assert wifi.view_for_tv(ctx, "office") == wifi.View(words=True)
    # A Guest TV has it unticked, the code only; a Kid's, ticked, the code only.
    assert wifi.view_for_tv(ctx, "den") == wifi.View(words=False)
    assert wifi.view_for_tv(ctx, "kids") == wifi.View(words=False)
    # A wall's tick is not a TV's, nor the other way round.
    assert wifi.view_for_tv(ctx, "kitchen") is None
    assert wifi.view_for_screen(ctx, "office") is None
    assert wifi.view_for_tv(ctx, None) is None
    card = asyncio.run(wifi.card_for_tv(ctx, "den"))
    assert card == {"ssid": "Visitors", "security": "WPA", "words": False,
                    "qr": "WIFI:T:WPA;S:Visitors;P:typed-in-42;;"}
    assert asyncio.run(wifi.card_for_tv(ctx, "office"))["password"] == "typed-in-42"
    assert asyncio.run(wifi.card_for_tv(ctx, "bedroom")) is None


def test_the_tvs_are_checked_as_the_screens_are() -> None:
    with pytest.raises(ValueError):
        wifi.WifiSettings(tvs=["../den"])
    assert wifi.WifiSettings(tvs=[" den ", "den"]).tvs == ["den"]
