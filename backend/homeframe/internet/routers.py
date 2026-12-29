"""Which router integration an entity is from, and the router's own devices
offered in the admin (#345).

Read from Home Assistant's entity registry snapshot only: nothing here calls
Home Assistant or a router. A device tracker of a router integration, and the
switch on the same device (UniFi Network's client switch, FRITZ!Box Tools'
"Internet access"), are offered as one device for a kid; the admin picks
whose it is.
"""

from __future__ import annotations

from typing import Any

#: Home Assistant platform -> the router the admin's note is about.
PLATFORMS: dict[str, str] = {
    "unifi": "unifi",
    "fritz": "fritz",
    "opnsense": "opnsense",
    "adguard": "adguard",
    "pi_hole": "pihole",
}
#: Integrations whose device trackers are a router's own list of devices on
#: the network (not a phone's GPS): offered as devices to give a kid.
TRACKER_PLATFORMS = frozenset({
    "unifi", "fritz", "opnsense", "tplink_omada", "asuswrt", "netgear", "mikrotik",
    "keenetic_ndms2", "ubus", "luci", "nmap_tracker", "ping", "huawei_lte", "vodafone_station",
    "ruckus_unleashed", "aruba", "cisco_ios", "tplink", "eero",
})
#: How the per-device switch of each integration blocks: off (UniFi's client
#: switch and FRITZ!Box's "Internet access" are on while allowed).
SWITCH_BLOCKS: dict[str, str] = {"unifi": "off", "fritz": "off"}
#: Most devices offered at once.
MOST_FOUND = 200


def router_of(info: Any) -> str:
    """"unifi", "fritz", "opnsense", "adguard", "pihole" or "other", from an
    entity's registry entry."""
    return PLATFORMS.get(str(getattr(info, "platform", "") or ""), "other")


def _snapshot(ctx: Any) -> dict[str, Any]:
    registry = getattr(ctx, "registry", None)
    snapshot = getattr(registry, "snapshot", None)
    if callable(snapshot):
        snapshot = snapshot()
    return dict(getattr(snapshot, "entities", None) or {})


def router_for(ctx: Any, entity_id: str) -> str:
    """The router an entity is from, or "other" when unknown."""
    info = _snapshot(ctx).get(entity_id)
    return router_of(info) if info is not None else "other"


def _switch_for(tracker: Any, switches: list[Any]) -> Any | None:
    """The per-device switch on the tracker's device, of the same integration."""
    mine = [s for s in switches
            if s.device_id == tracker.device_id and s.platform == tracker.platform]
    if not mine:
        return None
    # FRITZ!Box Tools has more than one switch on a device: the internet one.
    return min(mine, key=lambda s: (not s.entity_id.endswith("internet_access"), s.entity_id))


def found(ctx: Any) -> list[dict[str, Any]]:
    """The router's devices: each router device tracker with its block switch
    when its integration has one, for the admin to give to a kid."""
    entities = [e for e in _snapshot(ctx).values() if not getattr(e, "disabled", False)]
    switches = [e for e in entities if e.domain == "switch" and e.device_id]
    rows = []
    for tracker in entities:
        platform = str(getattr(tracker, "platform", "") or "")
        if tracker.domain != "device_tracker" or platform not in TRACKER_PLATFORMS:
            continue
        switch = _switch_for(tracker, switches) if tracker.device_id else None
        block = SWITCH_BLOCKS.get(platform, "") if switch is not None else ""
        rows.append({
            "name": (getattr(tracker, "device_name", None) or tracker.name
                     or tracker.entity_id.split(".", 1)[1])[:40],
            "online_entity": tracker.entity_id,
            "block_entity": switch.entity_id if block else "",
            "block": block or "none",
            "router": router_of(tracker),
            "platform": platform,
        })
    rows.sort(key=lambda r: (r["name"].casefold(), r["online_entity"]))
    return rows[:MOST_FOUND]
