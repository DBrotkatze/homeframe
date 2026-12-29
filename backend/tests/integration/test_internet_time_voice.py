"""Pausing a kid's internet by voice (#345, voice/internet.py): "pause Robin's
internet for an hour" from a grown-up the house's voice ID recognizes pauses
Robin's devices; nobody else's voice does (Tot, a household kid, included),
nor a Kid or Guest screen's. The same house as the grants by voice; no
router is ever called.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from tests.conftest import without_session
from tests.integration import test_permissions_unknown_voice as unknown_voice
from tests.integration import test_scoped_voice_api as scoped_api
from tests.integration.test_permissions_unknown_voice import SPEAKER, heard, put

house = scoped_api.house
people = unknown_voice.people

SATELLITE = {"device": "kitchen-speaker", "area": "kitchen"}


class Calls:
    def __init__(self) -> None:
        self.calls: list[tuple] = []

    async def call(self, domain, service, *, service_data=None, target=None, caller=""):
        self.calls.append((domain, service, target, service_data, caller))
        return SimpleNamespace(ok=True, error=None)


@pytest.fixture
def tot(app, admin_client, house, people, monkeypatch):
    """Robin's tablet (a kid profile) for internet time, switched on, and the
    voice ID set up. Returns the voice ID's state."""
    monkeypatch.setattr(app.state.ctx, "services", Calls())
    put(admin_client, voice_speaker_entity=SPEAKER)
    robin = admin_client.post("/api/chores/profiles", json={"name": "Robin"}).json()["id"]
    app.state.robin = robin
    saved = admin_client.put("/api/allowance/internet", json={"devices": [{
        "id": "tablet", "name": "Tablet", "person": robin,
        "online_entity": "device_tracker.tot_tablet", "block": "off",
        "block_entity": "switch.tot_tablet", "router": "unifi"}]})
    assert saved.status_code == 200, saved.text
    assert admin_client.put("/api/features/internet_time",
                            json={"enabled": True}).status_code == 200
    return people


def say(admin, bearer, state: str = "pause", who: str = "Robin", duration: str = "",
        **where) -> dict:
    with without_session(admin) as anon:
        response = anon.post("/api/integration/v1/voice/action", headers=bearer, json={
            "action": "internet", "who": who, "state": state, "duration": duration,
            "text": f"{state} {who}'s internet", **(where or SATELLITE)})
    assert response.status_code == 200, response.text
    return response.json()


def paused(app) -> bool:
    from homeframe.internet.service import internet_time_of

    return internet_time_of(app.state.ctx).pause_of(app.state.robin) is not None


@pytest.mark.adversarial
@pytest.mark.parametrize("speaker", ["stranger", "tot", None])
def test_only_a_recognized_grown_up_pauses_the_internet(app, admin_client, house, tot,
                                                        speaker) -> None:
    if speaker:
        heard(tot, speaker)
    else:
        tot.value = "@1"
    answer = say(admin_client, house)
    assert answer["ok"] is False
    assert answer["speech"] == "Only a grown-up I recognize can pause the internet by voice."
    assert not paused(app)
    refused = [e for e in app.state.ctx.audit.tail(50) if e["action"] == "voice.internet"]
    assert refused and refused[0]["detail"]["why"] == "speaker"


@pytest.mark.adversarial
@pytest.mark.parametrize("profile", ["kid", "guest"])
def test_a_kid_or_guest_screens_voice_never_pauses(app, admin_client, house, tot,
                                                   profile) -> None:
    put(admin_client, screens={"panel:playroom": {"profile": profile}})
    heard(tot, "alex")
    answer = say(admin_client, house, esphome="homeframe-playroom")
    assert answer["ok"] is False and answer["why"] == "never"
    assert not paused(app)


def test_a_grown_up_pauses_for_an_hour_and_turns_it_back_on(app, admin_client, house,
                                                            tot) -> None:
    heard(tot, "alex")
    answer = say(admin_client, house, duration="an hour")
    assert answer["ok"] is True, answer
    assert answer["speech"].startswith("Okay, Robin's internet is paused for 1 hour, until ")
    assert paused(app)
    answer = say(admin_client, house, state="resume")
    assert answer == {"handled": True, "ok": True,
                      "speech": "Okay, Robin's internet is back on."}
    assert not paused(app)
    audit = [e["action"] for e in app.state.ctx.audit.tail(50)]
    assert "internet_time.pause" in audit and "internet_time.resume" in audit


def test_until_resumed_too_long_and_nobody_with_devices(app, admin_client, house, tot) -> None:
    heard(tot, "alex")
    assert say(admin_client, house)["speech"] == (
        "Okay, Robin's internet is paused until you turn it back on.")
    assert say(admin_client, house, duration="2 days")["speech"].startswith(
        "By voice, a pause can last up to a day.")
    assert say(admin_client, house, who="Mia")["speech"] == (
        "Mia has no devices for internet time yet.")
    assert say(admin_client, house, who="Nobody")["speech"] == "I don't know who Nobody is."


def test_switched_off_it_says_so(app, admin_client, house, tot) -> None:
    admin_client.put("/api/features/internet_time", json={"enabled": False})
    heard(tot, "alex")
    assert say(admin_client, house)["speech"] == "Internet time isn't switched on."
