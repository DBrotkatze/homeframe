"""tv/reach.py: a TV paired over Wireless debugging is reached after its port moved (#333).

The issue's Chromecast: `tvs.adb_port` held the random wireless port, the TV
restarted, and "can't connect to 192.168.0.200:44757: Connection refused" was
every update from then on. The tablets' order (panels/android.py): the stored
port, classic network ADB on 5555, a scan for the new wireless port, then a
hold on 5555 and the port remembered.
"""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from homeframe.tv import adb, reach
from homeframe.tv import store as db

IP = "192.168.0.200"


@pytest.fixture(autouse=True)
def fresh():
    reach.forget()
    yield
    reach.forget()


def add_tv(port: int = 44757) -> dict[str, Any]:
    db.x(
        "insert into tvs (id, room, name, token_hash, config, last_ip, adb_port, created) "
        "values ('den', 'den', 'Den', '', '{}', ?, ?, 0)",
        IP,
        port,
    )
    return db.q("select * from tvs where id = 'den'")[0]


def stored_port() -> int:
    return db.q("select adb_port from tvs where id = 'den'")[0]["adb_port"]


class Tv:
    """The TV's ADB: the ports that answer as a device, every connect, scan and hold kept."""

    def __init__(self, monkeypatch, *, answers: set[int], wireless: int | None = None,
                 holds: bool = True) -> None:
        self.answers = set(answers)
        self.wireless = wireless
        self.holds = holds
        self.tried: list[int] = []
        self.scans = 0
        self.held: list[str] = []
        monkeypatch.setattr(adb, "connect", self.connect)
        monkeypatch.setattr(adb, "find_wireless_port", self.find)
        monkeypatch.setattr(adb, "tcpip", self.tcpip)

    async def connect(self, ip: str, port: int = 5555) -> str:
        self.tried.append(port)
        if port not in self.answers:
            raise adb.AdbError(
                f"can't connect to {ip}:{port}: failed to connect to '{ip}:{port}': "
                "Connection refused"
            )
        return f"{ip}:{port}"

    async def find(self, ip: str) -> str | None:
        self.scans += 1
        if self.wireless is None:
            return None
        self.answers.add(self.wireless)
        return await self.connect(ip, self.wireless)

    async def tcpip(self, target: str, ip: str, port: int = 5555, wait: float = 8.0) -> str:
        self.held.append(target)
        if not self.holds:
            raise adb.AdbError("5555 did not answer")
        self.answers.add(5555)
        return f"{ip}:{port}"


def test_a_stale_wireless_port_falls_back_to_5555(monkeypatch) -> None:
    tv = add_tv()
    fake = Tv(monkeypatch, answers={5555})
    assert asyncio.run(reach.target(tv)) == f"{IP}:5555"
    assert fake.tried == [44757, 5555]
    assert fake.scans == 0, "no scan when 5555 answers"
    assert fake.held == [], "already on 5555"
    assert stored_port() == 5555
    assert reach.lost("den") is None


def test_the_moved_port_is_found_held_on_5555_and_remembered(monkeypatch) -> None:
    tv = add_tv()
    fake = Tv(monkeypatch, answers=set(), wireless=41077)
    assert asyncio.run(reach.target(tv)) == f"{IP}:5555"
    assert fake.tried == [44757, 5555, 41077]
    assert fake.scans == 1
    assert fake.held == [f"{IP}:41077"]
    assert stored_port() == 5555
    # The next restart: the stored 5555 is gone, the scan finds the new port again.
    fake.answers = set()
    fake.wireless = 38211
    reach._scanned.clear()
    assert asyncio.run(reach.target(db.q("select * from tvs where id = 'den'")[0])) == f"{IP}:5555"
    assert fake.held[-1] == f"{IP}:38211"


def test_a_tv_that_will_not_hold_5555_keeps_its_new_wireless_port(monkeypatch) -> None:
    tv = add_tv()
    Tv(monkeypatch, answers=set(), wireless=41077, holds=False)
    assert asyncio.run(reach.target(tv)) == f"{IP}:41077"
    assert stored_port() == 41077


def test_a_wireless_port_that_still_answers_is_held_on_5555(monkeypatch) -> None:
    tv = add_tv()
    fake = Tv(monkeypatch, answers={44757})
    assert asyncio.run(reach.target(tv)) == f"{IP}:5555"
    assert fake.held == [f"{IP}:44757"]
    assert stored_port() == 5555


def test_a_typed_port_is_taken_as_given(monkeypatch) -> None:
    tv = add_tv()
    fake = Tv(monkeypatch, answers={5555}, wireless=41077)
    with pytest.raises(adb.AdbError, match="40000"):
        asyncio.run(reach.target(tv, port=40000))
    assert fake.tried == [40000]
    assert fake.scans == 0
    assert stored_port() == 44757
    assert "Connection refused" in (reach.lost("den") or "")


def test_a_typed_port_that_answers_is_not_switched_and_is_remembered(monkeypatch) -> None:
    """The setup guide sends the address it was given at every step: a switch
    to 5555 in one step would leave the next one knocking on a closed port."""
    tv = add_tv(5555)
    fake = Tv(monkeypatch, answers={37123})
    assert asyncio.run(reach.target(tv, port=37123)) == f"{IP}:37123"
    assert fake.held == []
    assert stored_port() == 37123


def test_a_typed_port_switched_meanwhile_finds_the_tv_on_5555(monkeypatch) -> None:
    """The guide's next step still sends the wireless port, but the screen
    watch reached the TV in between and held it on 5555."""
    tv = add_tv(5555)
    fake = Tv(monkeypatch, answers={5555})
    assert asyncio.run(reach.target(tv, port=37123)) == f"{IP}:5555"
    assert fake.tried == [37123, 5555]
    assert fake.scans == 0


def test_the_scan_runs_at_most_once_per_window(monkeypatch) -> None:
    tv = add_tv()
    fake = Tv(monkeypatch, answers=set())
    clock = {"now": 1000.0}
    monkeypatch.setattr(reach, "_now", lambda: clock["now"])
    for _ in range(3):
        with pytest.raises(adb.AdbError, match="44757"):
            asyncio.run(reach.target(tv))
    assert fake.scans == 1
    clock["now"] += reach.SCAN_EVERY_S
    with pytest.raises(adb.AdbError):
        asyncio.run(reach.target(tv))
    assert fake.scans == 2
    assert "Connection refused" in (reach.lost("den") or "")


def test_no_scan_for_a_tv_that_does_not_answer_at_all(monkeypatch) -> None:
    """Switched off: every port would wait out its timeout. Only a refusal says it is on."""
    tv = add_tv()
    fake = Tv(monkeypatch, answers=set())

    async def silent(ip: str, port: int = 5555) -> str:
        fake.tried.append(port)
        raise adb.AdbError(f"can't connect to {ip}:{port}: No route to host")

    monkeypatch.setattr(adb, "connect", silent)
    with pytest.raises(adb.AdbError):
        asyncio.run(reach.target(tv))
    assert fake.tried == [44757, 5555]
    assert fake.scans == 0


def test_a_polling_loop_looks_past_the_stored_port_only_when_due(monkeypatch) -> None:
    tv = add_tv()
    fake = Tv(monkeypatch, answers=set())
    clock = {"now": 1000.0}
    monkeypatch.setattr(reach, "_now", lambda: clock["now"])
    with pytest.raises(adb.AdbError):
        asyncio.run(reach.target(tv, background=True))
    assert fake.tried == [44757, 5555] and fake.scans == 1
    fake.tried.clear()
    for _ in range(5):
        clock["now"] += 10
        with pytest.raises(adb.AdbError):
            asyncio.run(reach.target(tv, background=True))
    assert fake.tried == [44757] * 5, "the stored port only, between scans"
    assert fake.scans == 1


def test_a_port_found_again_clears_the_lost_link(monkeypatch) -> None:
    tv = add_tv(5555)
    fake = Tv(monkeypatch, answers=set())
    with pytest.raises(adb.AdbError):
        asyncio.run(reach.target(tv))
    assert reach.lost("den")
    fake.answers = {5555}
    asyncio.run(reach.target(tv))
    assert reach.lost("den") is None
