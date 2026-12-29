"""A Home Assistant camera picked in Add a device while Frigate is in use is
Frigate's when it is the same camera (#366, ha/cameras.py `frigate_twin`), by
the rule a doorbell's camera is found by; else Home Assistant's. Made-up
cameras."""

from __future__ import annotations

from homeframe.api.window import device_candidate
from homeframe.ha.cameras import camera_named, frigate_twin


def _inputs(cameras: list[str]) -> dict:
    states = {
        eid: {"entity_id": eid, "state": "idle", "attributes": {"friendly_name": name}}
        for eid, name in (("camera.front_door", "Front door"), ("camera.attic", "Attic"))
    }
    return {"states": states, "registry": {}, "cameras": cameras}


def test_the_same_camera_by_frigates_name() -> None:
    frigate = ["Front_Door", "back_yard"]
    assert frigate_twin("camera.front_door", frigate) == "Front_Door"
    assert frigate_twin("camera.back_yard_cam", frigate) == "back_yard"
    assert frigate_twin("camera.attic", frigate) == ""
    # Home Assistant's own cameras (no Frigate) are never a twin.
    assert frigate_twin("camera.front_door", ["camera.front_door"]) == ""
    assert camera_named("", frigate) == ""


def test_a_picked_camera_is_frigates_when_frigate_has_it() -> None:
    with_frigate = _inputs(["front_door", "garage"])
    tile = device_candidate(with_frigate, "camera.front_door", "camera").tile()
    assert (tile["kind"], tile["camera"], tile["label"]) == ("camera", "front_door", "Front door")
    assert "entity" not in tile
    # A camera Frigate does not have: Home Assistant's picture.
    attic = device_candidate(with_frigate, "camera.attic", "camera").tile()
    assert attic["camera"] == "camera.attic"
    # No Frigate: Home Assistant's, as before.
    without = _inputs(["camera.front_door", "camera.attic"])
    front = device_candidate(without, "camera.front_door", "camera").tile()
    assert front["camera"] == "camera.front_door"
