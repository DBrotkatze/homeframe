"""The household's air settings (Settings → Calendars & weather → Air, pollen and UV).

Kept in their own record (`air` collection), read on every use, so a save is in
force at once. Every limit has a standard default (air/levels.py) and can be
moved: a house with someone who has asthma may want the line from Moderate air.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from homeframe.air.levels import POLLEN_LEVELS, Limits
from homeframe.core.logging import get_logger
from homeframe.ha.entity_ids import validate_entity_ids
from homeframe.storage.json_store import RecordNotFound, StorageError

log = get_logger(__name__)

COLLECTION = "air"
RECORD_ID = "settings"
SCHEMA_VERSION = 1

#: What a sensor is to Homeframe when the household says so: read as outdoor
#: air, as a room's air, or not at all.
Role = Literal["outdoor", "indoor", "off"]
PollenFrom = Literal["moderate", "high", "very_high"]


class AirSettings(BaseModel):
    #: The wall's line about the air outside, from this US AQI: 101 is
    #: "Unhealthy for sensitive groups", 151 "Unhealthy".
    outdoor_from: int = Field(default=101, ge=51, le=301)
    #: The same for a room's air (a PM2.5 or AQI sensor in a room).
    indoor_from: int = Field(default=101, ge=51, le=301)
    #: Pollen from this level.
    pollen_from: PollenFrom = "high"
    #: UV from this index: 6 is High, 8 Very high.
    uv_from: int = Field(default=6, ge=3, le=11)
    #: A room is stuffy from this much CO2, in ppm: open a window.
    co2_from: int = Field(default=1000, ge=600, le=5000)
    #: A room's humidity as a nudge (#371): dry under `dry_from` % (a
    #: humidifier), damp from `damp_from` % (a window or the fan).
    humidity: bool = True
    dry_from: int = Field(default=30, ge=15, le=45)
    damp_from: int = Field(default=60, ge=50, le=85)
    #: Also in the morning brief, for the day.
    brief: bool = True
    #: An alert on the walls and TVs when the air turns bad. Off unless turned on.
    alert: bool = False
    #: The alert from this US AQI, outdoors or in a room.
    alert_from: int = Field(default=151, ge=51, le=301)
    #: Sensors the household placed itself, by entity id: one found read the
    #: other way (a PM2.5 sensor on the porch is outdoor air), one left out,
    #: or one Homeframe did not find. Everything else is as found.
    sensors: dict[str, Role] = Field(default_factory=dict, max_length=64)

    @field_validator("sensors")
    @classmethod
    def _sensors(cls, values: dict[str, str]) -> dict[str, str]:
        validate_entity_ids(list(values))
        return values

    def limits(self) -> Limits:
        return Limits(
            outdoor_aqi=self.outdoor_from,
            indoor_aqi=self.indoor_from,
            pollen=POLLEN_LEVELS.index(self.pollen_from),
            uv=self.uv_from,
            co2=self.co2_from,
            dry=self.dry_from if self.humidity else None,
            damp=self.damp_from if self.humidity else None,
        )


def _collection(ctx: Any) -> Any:
    return ctx.store.collection(COLLECTION, current_version=SCHEMA_VERSION)


def load(ctx: Any) -> AirSettings:
    """The settings now; the defaults when none were saved or they cannot be read."""
    try:
        record = _collection(ctx).get(RECORD_ID)
    except RecordNotFound:
        return AirSettings()
    except (StorageError, AttributeError) as exc:
        log.error("air_settings_unreadable", error=str(exc)[:200])
        return AirSettings()
    try:
        return AirSettings.model_validate(record)
    except ValueError as exc:
        log.error("air_settings_invalid", error=str(exc)[:200])
        return AirSettings()


def save(ctx: Any, settings: AirSettings) -> AirSettings:
    _collection(ctx).put(RECORD_ID, settings.model_dump(mode="json"))
    log.info("air_settings_saved", alert=settings.alert, sensors=len(settings.sensors))
    return settings
