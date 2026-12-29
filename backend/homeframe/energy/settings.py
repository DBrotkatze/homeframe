"""Energy on the screens' settings (#347): what to read, when Home Assistant's
energy dashboard does not say it.

Everything here is an override. Left empty, each sensor comes from Home
Assistant's energy settings (`energy/get_prefs`: the grid's, the solar's and
the battery's power sensors) or, for the battery's charge and the car, from
the registry (energy/service.py `resolve`). Kept in its own record (`energy`
collection), read on every use, so a save is in force at once.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field, field_validator

from homeframe.core.logging import get_logger
from homeframe.ha.entity_ids import validate_entity_ids
from homeframe.storage.json_store import RecordNotFound, StorageError

log = get_logger(__name__)

COLLECTION = "energy"
RECORD_ID = "settings"
SCHEMA_VERSION = 1

#: The roles a sensor can be picked for, and the domains each one takes.
ROLES: dict[str, tuple[str, ...]] = {
    # What the whole house uses now (W or kW), when a sensor says it directly.
    "house_power": ("sensor",),
    # The grid now: positive when the house takes power, negative when it sends it.
    "grid_power": ("sensor",),
    # What the house sends to the grid now, as a positive number.
    "grid_export": ("sensor",),
    "solar_power": ("sensor",),
    # The home battery's charge, in %.
    "battery_level": ("sensor",),
    # The price of power now (a tariff or spot-price sensor).
    "price": ("sensor", "input_number", "number"),
    # The car's charger or the car's charging state.
    "car_charging": ("sensor", "binary_sensor"),
    # The car's charge level, in %.
    "car_battery": ("sensor",),
}


class EnergySettings(BaseModel):
    #: Picked by hand, by role (ROLES). A role left out is found on its own.
    entities: dict[str, str] = Field(default_factory=dict, max_length=len(ROLES))
    #: "Power is cheap" at or under this price, in the price sensor's unit.
    #: None: cheap is judged from the sensor's own list of today's prices.
    cheap_below: float | None = Field(default=None, ge=-100, le=100)
    #: "Good time to run the dishwasher" once this much solar is spare (W).
    solar_spare_w: int = Field(default=1000, ge=100, le=20000)
    #: The car's name on the screens; empty: Home Assistant's.
    car_name: str = Field(default="", max_length=40)

    @field_validator("entities")
    @classmethod
    def _entities(cls, values: dict[str, str]) -> dict[str, str]:
        out: dict[str, str] = {}
        for role, entity_id in values.items():
            if role not in ROLES:
                raise ValueError(f"{role!r} is not an energy role")
            entity_id = str(entity_id).strip()
            if not entity_id:
                continue
            validate_entity_ids([entity_id])
            if entity_id.split(".", 1)[0] not in ROLES[role]:
                raise ValueError(f"{entity_id!r} cannot be the {role.replace('_', ' ')}")
            out[role] = entity_id
        return out

    @field_validator("car_name")
    @classmethod
    def _name(cls, value: str) -> str:
        return " ".join(value.split())


def _collection(ctx: Any) -> Any:
    return ctx.store.collection(COLLECTION, current_version=SCHEMA_VERSION)


def load(ctx: Any) -> EnergySettings:
    """The settings now; the defaults when none were saved or they cannot be read."""
    try:
        record = _collection(ctx).get(RECORD_ID)
    except RecordNotFound:
        return EnergySettings()
    except (StorageError, AttributeError) as exc:
        log.error("energy_settings_unreadable", error=str(exc)[:200])
        return EnergySettings()
    try:
        return EnergySettings.model_validate(record)
    except ValueError as exc:
        log.error("energy_settings_invalid", error=str(exc)[:200])
        return EnergySettings()


def save(ctx: Any, settings: EnergySettings) -> EnergySettings:
    _collection(ctx).put(RECORD_ID, settings.model_dump(mode="json"))
    log.info("energy_settings_saved", roles=sorted(settings.entities))
    return settings
