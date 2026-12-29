"""Air quality, pollen and UV (air/, #350): what a reading means, which
sensors are found, what is worth saying, and the alert."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import pytest

from homeframe.air import levels, service, words
from homeframe.air.levels import Limits, Reading, Sensor
from homeframe.air.settings import AirSettings

# --- the scales ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("pm25", "aqi"),
    [
        (0, 0),
        (9.0, 50),
        (9.05, 50),
        (12.0, 56),
        (35.4, 100),
        (35.5, 101),
        (55.4, 150),
        (55.5, 151),
        (125.4, 200),
        (150.0, 225),
        (225.5, 301),
        (400, 500),
    ],
)
def test_pm25_becomes_the_us_aqi_by_the_epa_table(pm25: float, aqi: int) -> None:
    assert levels.pm25_to_aqi(pm25) == aqi


@pytest.mark.parametrize(
    ("aqi", "band"),
    [
        (0, "good"),
        (50, "good"),
        (51, "moderate"),
        (101, "sensitive"),
        (151, "unhealthy"),
        (201, "very_unhealthy"),
        (301, "hazardous"),
    ],
)
def test_the_aqi_bands(aqi: int, band: str) -> None:
    assert levels.aqi_band(aqi) == band


@pytest.mark.parametrize(
    ("uv", "band"),
    [
        (0, "low"),
        (2.9, "low"),
        (3, "moderate"),
        (6, "high"),
        (8, "very_high"),
        (11, "extreme"),
    ],
)
def test_the_uv_bands(uv: float, band: str) -> None:
    assert levels.uv_band(uv) == band


@pytest.mark.parametrize(
    ("state", "attributes", "platform", "level"),
    [
        ("4", {}, "", 4),  # Google's Universal Pollen Index
        ("very_high", {}, "", 5),  # Tomorrow.io's words
        ("Very High", {}, "", 5),
        ("medium", {}, "", 3),
        ("2", {"category": "HIGH"}, "", 4),  # a category beside the number wins
        ("8.1", {}, "iqvia", 4),  # Pollen.com's 0-12: medium-high
        ("10.2", {}, "iqvia", 5),
        ("0", {}, "iqvia", 0),
        ("8.1", {}, "", None),  # a number on no scale we know
        ("lots", {}, "", None),
    ],
)
def test_pollen_levels_from_each_kind_of_sensor(
    state: str, attributes: dict, platform: str, level: int | None
) -> None:
    assert levels.pollen_level(state, attributes, platform=platform) == level


def test_which_pollen_from_the_name() -> None:
    assert levels.pollen_kind("sensor.home_grass_pollen") == "grass"
    assert levels.pollen_kind("sensor.birch", "Birch") == "tree"
    assert levels.pollen_kind("sensor.ragweed_index") == "weed"
    assert levels.pollen_kind("sensor.pollen_index") == ""


def test_a_reading_is_left_out_when_the_sensor_says_nothing() -> None:
    pm = Sensor("sensor.porch_pm25", "pm25", True)
    assert levels.read(pm, {"state": "unavailable"}) is None
    assert levels.read(pm, {"state": "12", "attributes": {"unit_of_measurement": "ppm"}}) is None
    assert (
        levels.read(pm, {"state": "12", "attributes": {"unit_of_measurement": "µg/m³"}}).value == 56
    )
    uv = Sensor("weather.home", "uv", True, attribute="uv_index")
    assert levels.read(uv, {"state": "sunny", "attributes": {}}) is None
    assert levels.read(uv, {"state": "sunny", "attributes": {"uv_index": 7.2}}).value == 7.2


# --- what is said ----------------------------------------------------------------------------


def _r(entity: str, measure: str, value: float, *, outdoor: bool = True, room: str = "") -> Reading:
    return Reading(Sensor(entity, measure, outdoor, room=room), value)


def test_a_good_day_says_nothing() -> None:
    readings = [
        _r("sensor.aqi", "aqi", 42),
        _r("sensor.grass_pollen", "pollen", 2),
        _r("sensor.uv_index", "uv", 4),
        _r("sensor.co2", "co2", 700, outdoor=False, room="Kitchen"),
    ]
    assert levels.notices(readings, Limits()) == []


def test_the_worst_of_each_is_said_most_pressing_first() -> None:
    readings = [
        _r("sensor.airnow_aqi", "aqi", 162),
        _r("sensor.purpleair_pm25", "pm25", 120),
        _r("sensor.kitchen_pm25", "pm25", 130, outdoor=False, room="Kitchen"),
        _r("sensor.tree_pollen", "pollen", 3),
        _r("sensor.grass_pollen", "pollen", 5),
        _r("sensor.uv_index", "uv", 7.4),
    ]
    assert levels.notices(readings, Limits()) == [
        {"kind": "outdoor", "band": "unhealthy", "aqi": 162},
        {"kind": "indoor", "band": "sensitive", "aqi": 130, "room": "Kitchen"},
        {"kind": "pollen", "band": "very_high", "pollen": "grass"},
        {"kind": "uv", "band": "high", "uv": 7},
    ]


def test_a_stuffy_room_is_told_to_open_a_window_only_while_the_air_outside_is_fine() -> None:
    stuffy = _r("sensor.bedroom_co2", "co2", 1400, outdoor=False, room="Bedroom")
    assert levels.notices([stuffy, _r("sensor.aqi", "aqi", 30)], Limits()) == [
        {"kind": "stuffy", "ppm": 1400, "room": "Bedroom"}
    ]
    assert [
        n["kind"] for n in levels.notices([stuffy, _r("sensor.aqi", "aqi", 180)], Limits())
    ] == ["outdoor"]


def test_the_limits_move_each_line() -> None:
    readings = [
        _r("sensor.aqi", "aqi", 60),
        _r("sensor.pollen", "pollen", 3),
        _r("sensor.uv_index", "uv", 4),
    ]
    asthma = AirSettings(outdoor_from=51, pollen_from="moderate", uv_from=3).limits()
    assert [n["kind"] for n in levels.notices(readings, asthma)] == ["outdoor", "pollen", "uv"]
    assert levels.notices(readings, AirSettings().limits()) == []


def test_no_sun_no_sunscreen_but_the_brief_says_the_days_peak() -> None:
    readings = [_r("sensor.uv_index", "uv", 9)]
    assert levels.notices(readings, Limits(), daylight=False) == []
    assert levels.notices([], Limits(), daylight=False, uv_today=8) == [
        {"kind": "uv", "band": "very_high", "uv": 8}
    ]
    room = _r("sensor.kitchen_pm25", "pm25", 200, outdoor=False, room="Kitchen")
    assert levels.notices([room], Limits(), indoor=False) == []


# --- finding the sensors ------------------------------------------------------------------


@dataclass
class Info:
    entity_id: str
    name: str = ""
    device_class: str | None = None
    unit_of_measurement: str | None = None
    area_name: str | None = None
    platform: str = ""
    entity_category: str | None = None
    disabled: bool = False

    @property
    def domain(self) -> str:
        return self.entity_id.split(".", 1)[0]


HOUSE = [
    Info("sensor.airnow_aqi", "AirNow AQI", "aqi", platform="airnow"),
    Info("sensor.vindstyrka_pm25", "Kitchen PM2.5", "pm25", "µg/m³", area_name="Kitchen"),
    Info("sensor.porch_pm25", "Porch PM2.5", "pm25", "µg/m³", area_name="Front porch"),
    Info("sensor.bedroom_co2", "Bedroom CO2", "carbon_dioxide", "ppm", area_name="Bedroom"),
    Info("sensor.home_grass_pollen", "Grass pollen"),
    Info("sensor.pollen_sensor_battery", "Pollen sensor battery", "battery", "%"),
    Info(
        "sensor.current_uv_index",
        "Current UV index",
        unit_of_measurement="UV index",
        platform="openuv",
    ),
    Info("sensor.max_uv_index", "Max UV index", unit_of_measurement="UV index", platform="openuv"),
    Info("sensor.uv_lamp_power", "UV lamp power", "power", "W"),
    Info("sensor.kitchen_pm25_diag", "PM2.5 raw", "pm25", entity_category="diagnostic"),
    Info(
        "sensor.kitchen_temperature",
        "Kitchen temperature",
        "temperature",
        "°F",
        area_name="Kitchen",
    ),
    Info("weather.forecast_home", "Home"),
]


def test_the_sensors_are_found_and_placed_from_the_registry() -> None:
    found = {s.entity_id: s for s in service.discover(HOUSE, weather="weather.forecast_home")}
    assert set(found) == {
        "sensor.airnow_aqi",
        "sensor.vindstyrka_pm25",
        "sensor.porch_pm25",
        "sensor.bedroom_co2",
        "sensor.home_grass_pollen",
        "sensor.current_uv_index",
        "sensor.max_uv_index",
        "weather.forecast_home",
    }
    assert (found["sensor.airnow_aqi"].measure, found["sensor.airnow_aqi"].outdoor) == ("aqi", True)
    kitchen = found["sensor.vindstyrka_pm25"]
    assert (kitchen.measure, kitchen.outdoor, kitchen.room) == ("pm25", False, "Kitchen")
    assert found["sensor.porch_pm25"].outdoor  # an outdoors area
    assert (found["sensor.bedroom_co2"].measure, found["sensor.bedroom_co2"].room) == (
        "co2",
        "Bedroom",
    )
    assert found["weather.forecast_home"].attribute == "uv_index"
    assert service.is_peak(found["sensor.max_uv_index"])
    assert not service.is_peak(found["sensor.current_uv_index"])


def test_the_household_places_leaves_out_and_adds_sensors() -> None:
    placed = {
        "sensor.vindstyrka_pm25": "outdoor",
        "sensor.airnow_aqi": "off",
        "sensor.garage_air": "indoor",
        "sensor.unknown_thing": "indoor",
        "sensor.balcony_air": "outdoor",
    }
    states = {
        "sensor.garage_air": {
            "state": "14",
            "attributes": {"device_class": "pm25", "friendly_name": "Garage air"},
        },
        "sensor.unknown_thing": {"state": "on", "attributes": {}},
        "sensor.balcony_air": {"state": "48", "attributes": {"unit_of_measurement": "µg/m³"}},
    }
    found = {s.entity_id: s for s in service.discover(HOUSE, placed=placed, states=states.get)}
    assert found["sensor.vindstyrka_pm25"].outdoor
    assert "sensor.airnow_aqi" not in found
    assert (found["sensor.garage_air"].measure, found["sensor.garage_air"].outdoor) == (
        "pm25",
        False,
    )
    assert "sensor.unknown_thing" not in found
    assert (found["sensor.balcony_air"].measure, found["sensor.balcony_air"].outdoor) == (
        "pm25",
        True,
    )


# --- the service ------------------------------------------------------------------------------


class States:
    def __init__(self, states: dict[str, dict[str, Any]]) -> None:
        self.states = states
        self.held: set[str] = set()

    def get(self, entity_id: str) -> dict[str, Any] | None:
        return self.states.get(entity_id)

    async def acquire(self, ids: Any) -> None:
        self.held |= set(ids)

    async def release(self, ids: Any) -> None:
        self.held -= set(ids)


class House:
    def __init__(self) -> None:
        self.alerts: dict[str, dict[str, Any]] = {}
        self.raised: list[dict[str, Any]] = []

    def raise_alert(self, **alert: Any) -> None:
        self.alerts[alert["key"]] = alert
        self.raised.append(alert)

    async def dismiss(self, key: str, *, caller: str) -> bool:
        return self.alerts.pop(key, None) is not None


class Ctx:
    def __init__(self, states: dict[str, dict[str, Any]], settings: AirSettings) -> None:
        self.states = States(states)
        self.house = House()
        self.settings = settings


def _service(
    monkeypatch: pytest.MonkeyPatch,
    states: dict,
    settings: AirSettings | None = None,
    *,
    on: bool = True,
) -> tuple[service.AirService, Ctx]:
    ctx = Ctx(states, settings or AirSettings())
    air = service.AirService(ctx, clock=lambda: datetime(2026, 6, 1, 12, 0).astimezone())
    monkeypatch.setattr(air, "on", lambda: on)
    monkeypatch.setattr(air, "settings", lambda: ctx.settings)
    monkeypatch.setattr(
        air,
        "find",
        lambda: [
            Sensor("sensor.airnow_aqi", "aqi", True),
            Sensor("sensor.kitchen_pm25", "pm25", False, room="Kitchen"),
            Sensor("sensor.current_uv_index", "uv", True),
            Sensor("sensor.max_uv_index", "uv", True),
        ],
    )
    return air, ctx


def test_the_wall_hears_the_air_now_and_the_brief_the_day(monkeypatch: pytest.MonkeyPatch) -> None:
    states = {
        "sensor.airnow_aqi": {"state": "40"},
        "sensor.kitchen_pm25": {"state": "60", "attributes": {"unit_of_measurement": "µg/m³"}},
        "sensor.current_uv_index": {"state": "1"},
        "sensor.max_uv_index": {"state": "8.6"},
        "sun.sun": {"state": "above_horizon"},
    }
    air, ctx = _service(monkeypatch, states)
    now = asyncio.run(air.now())
    assert now == [{"kind": "indoor", "band": "unhealthy", "aqi": 154, "room": "Kitchen"}]
    assert ctx.states.held == {
        "sensor.airnow_aqi",
        "sensor.kitchen_pm25",
        "sensor.current_uv_index",
        "sensor.max_uv_index",
        "sun.sun",
    }
    # The day's: no rooms, today's peak UV (the sensor's or the forecast's).
    assert asyncio.run(air.for_brief()) == [{"kind": "uv", "band": "very_high", "uv": 9}]
    assert asyncio.run(air.for_brief(uv_today=11.2)) == [
        {"kind": "uv", "band": "extreme", "uv": 11}
    ]
    ctx.settings = AirSettings(brief=False)
    assert asyncio.run(air.for_brief()) == []


def test_off_says_nothing_and_holds_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    air, ctx = _service(monkeypatch, {"sensor.airnow_aqi": {"state": "250"}}, on=False)
    assert asyncio.run(air.now()) == []
    asyncio.run(air.refresh())
    assert ctx.states.held == set()


def test_the_alert_comes_once_clears_with_a_margin_and_waits_after_a_dismiss(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    states = {"sensor.airnow_aqi": {"state": "120"}, "sensor.kitchen_pm25": {"state": "5"}}
    air, ctx = _service(monkeypatch, states, AirSettings(alert=True))
    asyncio.run(air.refresh())

    def tick() -> None:
        asyncio.run(air.tick())

    tick()
    assert ctx.house.raised == []
    states["sensor.airnow_aqi"]["state"] = "165"
    tick()
    tick()
    assert [a["key"] for a in ctx.house.raised] == ["air-outdoor"]
    assert ctx.house.raised[0]["title"] == "The air outside is unhealthy"
    assert "Close the windows" in ctx.house.raised[0]["message"]
    # Just under the line: still up. Well under it: cleared.
    states["sensor.airnow_aqi"]["state"] = "148"
    tick()
    assert "air-outdoor" in ctx.house.alerts
    states["sensor.airnow_aqi"]["state"] = "90"
    tick()
    assert "air-outdoor" not in ctx.house.alerts
    # Bad again, dismissed on a wall: not raised again until it has been better.
    states["sensor.airnow_aqi"]["state"] = "170"
    tick()
    asyncio.run(ctx.house.dismiss("air-outdoor", caller="wall"))
    tick()
    assert len(ctx.house.raised) == 2
    # A room's air while the air outside is bad too: keep the windows shut.
    states["sensor.kitchen_pm25"]["state"] = "80"
    tick()
    indoor = ctx.house.raised[-1]
    assert (indoor["key"], indoor["title"]) == ("air-indoor", "Kitchen: the air is poor")
    assert "keep the windows shut" in indoor["message"]


def test_no_alert_unless_it_is_turned_on(monkeypatch: pytest.MonkeyPatch) -> None:
    air, ctx = _service(monkeypatch, {"sensor.airnow_aqi": {"state": "300"}})
    asyncio.run(air.refresh())
    asyncio.run(air.tick())
    assert ctx.house.raised == []


def test_the_alert_words_in_each_language() -> None:
    for tag in ("en-US", "de-DE", "ar"):
        for key in words.WORDS["en"]:
            assert words.WORDS[tag.split("-")[0]][key]
    assert words.word("de-AT", "outdoor_message", aqi=160).startswith("Luftqualitätsindex 160")
    assert words.word("fr-FR", "indoor_title", room="Cuisine") == "Cuisine: the air is poor"
    assert set(words.WORDS["de"]) == set(words.WORDS["en"]) == set(words.WORDS["ar"])
