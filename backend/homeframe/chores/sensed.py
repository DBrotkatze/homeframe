"""Chores made by sensors (#352): the rule's reading, its condition and its hold.

Pure helpers for `service.py` and `api/chores.py`:

- what a rule reads from an entity's state (`reading`): a number for
  above, below and equals, the state's words for a state rule, and None for
  anything it cannot read (`unavailable`, `unknown`, a word where a number
  should be), which changes nothing;
- whether that reading needs doing (`needs_doing`), with the margin that keeps a
  number wobbling round its line from flapping;
- what one look at the sensor does (`step`): track when the condition last
  changed, make the chore once it has held, clear it once normal has held;
- the presets the admin offers (`suggest`), found from the house's own Home
  Assistant entities by device class, name and unit: a plant's moisture, a
  litter box's count or fill level, a filter's life left, the dishwasher's
  "clean".

The feature (`sensor_chores` in features/registry.yaml) is off until a
person turns it on; with it off nothing here is read and nothing is held.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from homeframe.chores.house import _done_states, entity_name, suggest_triggers
from homeframe.chores.model import SensorRule

FEATURE = "sensor_chores"
#: Readings that say nothing about the sensor: a restart, a dropped link.
SILENT = frozenset({"unavailable", "unknown", "none", ""})
_TOKENS = re.compile(r"[^a-z0-9]+")
_NUMBER = re.compile(r"^-?\d+(\.\d+)?$")

#: Device classes that never say a chore needs doing.
SKIP_CLASSES = frozenset({"timestamp", "battery", "signal_strength", "temperature", "weight",
                          "duration", "date", "connectivity", "problem", "update"})
PRESETS = ("plant", "litter", "filter", "dishwasher")
#: What a preset suggests, before the house's own names: the condition, the
#: chore's words, and the hold that suits it. The chore's name is said by the
#: admin in its language (`admin.chores.sensors.preset.<kind>.chore`).
DEFAULTS: dict[str, dict[str, Any]] = {
    # Moisture under 20 % is dry for most houseplants; back over 25 % is watered.
    "plant": {"op": "below", "value": 20.0, "margin": 5.0, "hold_minutes": 30,
              "due_minutes": 720, "points": 1},
    # A count of visits since it was last cleaned, or how full its drawer is.
    "litter": {"op": "above", "value": 8.0, "margin": 0.0, "hold_minutes": 5,
               "due_minutes": 240, "points": 2},
    # Life left, in percent: change it under 10 %.
    "filter": {"op": "below", "value": 10.0, "margin": 5.0, "hold_minutes": 60,
               "due_minutes": 1440, "points": 2},
    "dishwasher": {"op": "state", "states": ["clean"], "hold_minutes": 2,
                   "due_minutes": 120, "points": 1},
}
MAX_SUGGESTIONS = 30


def reading(rule: SensorRule, state: dict[str, Any] | None) -> float | str | None:
    """What the rule reads now from `state` (Home Assistant's, with its
    attributes), or None when there is nothing to read."""
    if not state:
        return None
    if rule.attribute:
        raw = (state.get("attributes") or {}).get(rule.attribute)
    else:
        raw = state.get("state")
    if raw is None or isinstance(raw, (dict, list)):
        return None
    if isinstance(raw, bool):
        raw = "on" if raw else "off"
    if rule.op == "state":
        word = str(raw).strip().lower()
        return None if word in SILENT else word
    if isinstance(raw, (int, float)):
        return float(raw)
    text = str(raw).strip().replace(",", ".")
    if not _NUMBER.match(text):
        return None
    return float(text)


def needs_doing(rule: SensorRule, value: float | str, was: bool) -> bool:
    """Whether `value` says the chore needs doing, given whether it already did
    (`was`): a number has to come back past its line by the margin."""
    if rule.op == "state":
        return str(value) in rule.states
    number = float(value)
    line = float(rule.value or 0)
    if rule.op == "equals":
        return abs(number - line) < 1e-9
    if rule.op == "below":
        return number <= line + rule.margin if was else number < line
    # above
    return number >= line - rule.margin if was else number > line


@dataclass
class Look:
    """What one look at a rule's sensor did: the track to keep, and whether to
    make the chore (`make`) or clear it (`clear`)."""

    track: dict[str, Any]
    make: bool = False
    clear: bool = False
    changed: bool = False


def step(rule: SensorRule, track: dict[str, Any] | None, value: float | str | None,
         now: datetime, *, open_now: bool) -> Look:
    """One look at the sensor.

    `track` is what the last looks left (`bad`: whether it needed doing,
    `since`: when that last changed, `made`: a chore was made and the sensor
    has not been normal for the hold since); None the first time, when a
    sensor that already needs doing makes its chore once the hold has passed.
    """
    track = dict(track or {})
    changed = False
    if value is None:
        # Nothing to read: no change, and the hold goes on counting from before.
        return Look(track=track)
    was = bool(track.get("bad"))
    bad = needs_doing(rule, value, was)
    if "since" not in track or bad != was:
        track["bad"] = bad
        track["since"] = now.isoformat(timespec="seconds")
        changed = True
    try:
        since = datetime.fromisoformat(track["since"])
    except (TypeError, ValueError):
        since = now
        track["since"] = now.isoformat(timespec="seconds")
        changed = True
    held = now - since >= timedelta(minutes=rule.hold_minutes)
    look = Look(track=track)
    if bad and held and not track.get("made"):
        track["made"] = True
        look.make = True
        changed = True
    elif not bad and held:
        if track.get("made"):
            track["made"] = False
            changed = True
        if open_now:
            look.clear = True
    look.changed = changed
    return look


# --- presets -------------------------------------------------------------------------


def _words(*parts: Any) -> set[str]:
    return set(_TOKENS.split(" ".join(str(p or "") for p in parts).lower())) - {""}


def _kind(entity_id: str, info: Any, attributes: dict[str, Any]) -> str | None:
    """Which preset an entity fits, from its device class, name and unit."""
    domain = entity_id.partition(".")[0]
    if domain not in ("sensor", "binary_sensor"):
        return None
    device_class = str(getattr(info, "device_class", None) or attributes.get("device_class") or "")
    unit = str(getattr(info, "unit_of_measurement", None)
               or attributes.get("unit_of_measurement") or "").strip().lower()
    words = _words(entity_id, getattr(info, "name", ""), getattr(info, "device_name", ""),
                   attributes.get("friendly_name"))
    if domain == "sensor" and device_class == "moisture":
        return "plant"
    if device_class in SKIP_CLASSES or words & {"total", "battery", "last", "weight"}:
        # When it was last seen, how much the cat weighs, its battery: not a chore.
        return None
    if domain == "sensor" and words & {"moisture", "soil"} and unit == "%":
        return "plant"
    if words & {"litter", "litterbox", "litterrobot"}:
        if "level" in words and not words & {"waste", "drawer"}:
            # How much litter is left: a refill, not a clean, and high is good.
            return None
        return "litter"
    if words & {"filter"} and (words & {"life", "remaining", "left"} or unit in ("%", "d", "days")):
        return "filter"
    return None


def _number_rule(kind: str, entity_id: str, unit: str, attributes: dict[str, Any],
                 info: Any) -> dict[str, Any]:
    rule = {key: DEFAULTS[kind][key] for key in ("op", "value", "margin", "hold_minutes",
                                                 "due_minutes")}
    if kind == "litter":
        words = _words(entity_id, getattr(info, "name", ""))
        if unit == "%" or words & {"drawer", "full"}:
            # How full its waste drawer is, in percent.
            rule.update(value=80.0, margin=10.0)
    if kind == "filter" and unit in ("d", "days"):
        # Days left rather than percent.
        rule.update(value=7.0, margin=0.0)
    return rule


def _device(info: Any) -> str:
    """The device an entity is on, by the house's own name for it ("Fern"):
    what the admin names a preset's chore after, in its own language (a
    template such as "Water the {plant}"), rather than words cut out of the
    entity's English name."""
    return str(getattr(info, "device_name", None) or "").strip()


def suggest(ctx: Any, states: dict[str, dict[str, Any]] | None = None,
            *, taken: set[str] | None = None) -> list[dict[str, Any]]:
    """Presets worth offering, from what the house has: `{kind, entity_id,
    name, area, device, unit, rule (a SensorRule's fields), points, state}`,
    best first. An entity a rule already reads (`taken`) is not offered again."""
    states = states or {}
    taken = taken or set()
    registry = getattr(ctx, "registry", None)
    entities = registry.snapshot.entities if registry is not None else {}
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for entity_id, info in entities.items():
        if entity_id in taken or getattr(info, "disabled", False) or getattr(
                info, "hidden", False):
            continue
        if getattr(info, "entity_category", None) == "config":
            continue
        state = states.get(entity_id) or {}
        attributes = state.get("attributes") or {}
        kind = _kind(entity_id, info, attributes)
        if kind is None:
            continue
        unit = str(getattr(info, "unit_of_measurement", None)
                   or attributes.get("unit_of_measurement") or "").strip().lower()
        domain = entity_id.partition(".")[0]
        if domain == "binary_sensor" or (domain == "sensor" and not unit
                                         and not _NUMBER.match(str(state.get("state") or ""))):
            if kind != "litter":
                continue
            # A litter box that says "full" (or a binary sensor that is on when it is).
            options = [str(o) for o in (attributes.get("options") or []) if isinstance(o, str)]
            if domain == "binary_sensor":
                if not _words(entity_id, getattr(info, "name", "")) & {"full", "drawer"}:
                    continue
                words = ["on"]
            else:
                words = [o.lower() for o in options if _words(o) & {"full"}]
                if not words:
                    continue
            rule: dict[str, Any] = {"op": "state", "states": words[:6], "hold_minutes": 5,
                                    "due_minutes": DEFAULTS[kind]["due_minutes"]}
        else:
            rule = _number_rule(kind, entity_id, unit, attributes, info)
        rule.update(entity_id=entity_id, preset=kind)
        out.append({
            "kind": kind, "entity_id": entity_id,
            "name": getattr(info, "name", None) or entity_name(ctx, entity_id),
            "area": str(getattr(info, "area_name", "") or ""),
            "device": _device(info),
            "unit": unit, "rule": rule, "points": DEFAULTS[kind]["points"],
            "state": state.get("state"),
        })
        seen.add(entity_id)
    # The dishwasher: the appliances chores already know (#145), its done states.
    for found in suggest_triggers(ctx, states):
        if found["kind"] != "dishwasher" or found["entity_id"] in taken | seen:
            continue
        info = entities.get(found["entity_id"])
        domain = found["entity_id"].partition(".")[0]
        done = found["states"] or _done_states(
            "dishwasher", domain, getattr(info, "device_class", None), found["options"])
        out.append({
            "kind": "dishwasher", "entity_id": found["entity_id"], "name": found["name"],
            "area": str(getattr(info, "area_name", "") or ""), "device": _device(info),
            "unit": "",
            "rule": {"entity_id": found["entity_id"], "preset": "dishwasher", "op": "state",
                     "states": done[:6], "hold_minutes": DEFAULTS["dishwasher"]["hold_minutes"],
                     "due_minutes": DEFAULTS["dishwasher"]["due_minutes"]},
            "points": DEFAULTS["dishwasher"]["points"], "options": found["options"],
            "state": found["state"],
        })
    order = {kind: index for index, kind in enumerate(PRESETS)}
    out.sort(key=lambda s: (order[s["kind"]], str(s["name"]).lower()))
    return out[:MAX_SUGGESTIONS]
