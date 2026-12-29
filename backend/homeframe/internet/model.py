"""A network device the admin gave to a kid for internet time (#345): what
says it is online, and how the house's router blocks it.

Only what Home Assistant already has for the router: UniFi Network's and
FRITZ!Box Tools' device trackers and their per-device switches (on: allowed),
an OPNsense or other firewall rule's switch (on: blocked), or a script of the
house's own (AdGuard Home and Pi-hole have no per-device switch in Home
Assistant; a script can call their API). Nothing here talks to a router.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from homeframe.chores.model import ITEM_ID_PATTERN, PERSON_REF_PATTERN
from homeframe.ha.entity_ids import valid_entity_id

#: The ledger's kind for internet minutes (allowance/model.py KINDS).
KIND = "internet"
#: The feature that has to be on (features/registry.yaml).
FEATURE = "internet_time"

#: What "online" can be read from: a router's device tracker (home), a
#: binary sensor or switch (on), or a data-rate sensor (at or above a number).
ONLINE_DOMAINS = frozenset({"device_tracker", "binary_sensor", "switch", "sensor",
                            "input_boolean"})
#: A device tracker in one of these is connected to the house's network.
ONLINE_STATES = frozenset({"home", "on", "connected"})
#: A data-rate sensor at or above this, in its own unit, is a device in use,
#: unless the admin says otherwise.
DEFAULT_RATE = 0.1

#: How the router blocks it:
#: - "off": a switch that blocks when turned off (UniFi Network's client
#:   switch, FRITZ!Box Tools' "Internet access").
#: - "on": a switch that blocks when turned on (a firewall rule's switch, as
#:   the OPNsense integration has one per rule).
#: - "script": a script of the house's own, run with `blocked` true or false.
#: - "none": nothing is blocked; the time is only counted.
Block = Literal["off", "on", "script", "none"]
BLOCK_DOMAINS: dict[str, frozenset[str]] = {
    "off": frozenset({"switch"}), "on": frozenset({"switch"}), "script": frozenset({"script"}),
}
BLOCK_ERRORS = {
    "off": "pick the switch that blocks it",
    "on": "pick the switch that blocks it",
    "script": "pick a script to run",
}

#: Which integration a device's switch is from, as the admin's note says what
#: each one can do (routers.py `router_of`).
Router = Literal["unifi", "fritz", "opnsense", "adguard", "pihole", "other"]


class NetDevice(BaseModel):
    id: str = Field(pattern=ITEM_ID_PATTERN)
    name: str = Field(min_length=1, max_length=40)
    # Whose it is: their internet time counts while it is online, and it is
    # blocked when their time is up.
    person: str = Field(pattern=PERSON_REF_PATTERN)
    # What says it is online; "" nothing (it is blocked but never counted).
    online_entity: str = ""
    # For a data-rate sensor: in use at or above this, in the sensor's unit.
    rate: float | None = Field(default=None, gt=0, le=100_000)
    block: Block = "off"
    block_entity: str = ""
    router: Router = "other"
    active: bool = True

    @field_validator("online_entity")
    @classmethod
    def _online(cls, value: str) -> str:
        if value and (not valid_entity_id(value)
                      or value.split(".", 1)[0] not in ONLINE_DOMAINS):
            raise ValueError("pick a device tracker, binary sensor, switch or data-rate sensor")
        return value

    @model_validator(mode="after")
    def _block(self) -> NetDevice:
        if self.block == "none":
            self.block_entity = ""
            return self
        entity = self.block_entity
        domain = entity.split(".", 1)[0] if "." in entity else ""
        if not valid_entity_id(entity) or domain not in BLOCK_DOMAINS[self.block]:
            raise ValueError(BLOCK_ERRORS[self.block])
        return self

    def online(self, state: str | None) -> bool:
        """Whether its online entity's state says it is in use now."""
        if not self.online_entity:
            return False
        value = (state or "").strip().lower()
        if self.online_entity.startswith("sensor."):
            try:
                return float(value) >= (self.rate or DEFAULT_RATE)
            except ValueError:
                return False
        return value in ONLINE_STATES

    def blocked_by(self, state: str | None) -> bool | None:
        """Whether its block switch's state says it is blocked now; None when
        that can't be read (a script, nothing, or a switch Home Assistant
        doesn't have)."""
        value = (state or "").strip().lower()
        if self.block not in ("off", "on") or value not in ("on", "off"):
            return None
        return value == self.block

    @property
    def changes(self) -> str:
        """What blocking it acts on: a device whose switch changed is let go
        by the old one first."""
        return f"{self.block}:{self.block_entity}"


class InternetSetup(BaseModel):
    devices: list[NetDevice] = Field(default_factory=list, max_length=64)

    @field_validator("devices")
    @classmethod
    def _one_each(cls, value: list[NetDevice]) -> list[NetDevice]:
        ids = [d.id for d in value]
        if len(set(ids)) != len(ids):
            raise ValueError("each device needs its own id")
        blocks = [d.block_entity for d in value if d.block in ("off", "on")]
        if len(set(blocks)) != len(blocks):
            raise ValueError("each switch blocks one device")
        return value

    def of(self, person: str) -> list[NetDevice]:
        return [d for d in self.devices if d.person == person and d.active]

    def people(self) -> list[str]:
        return sorted({d.person for d in self.devices if d.active})
