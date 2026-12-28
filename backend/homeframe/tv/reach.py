"""Reaching a TV over ADB: every TV path that connects comes through here (#333).

A Google TV (Chromecast, Streamer) is paired over Wireless debugging, whose
port is random and new at every restart, so the port in `tvs.adb_port` goes
stale: "can't connect to 192.168.0.200:44757: Connection refused" and the TV
never updated again. The same order the tablets use (tv/adb.py `reach`): the
stored port, then classic network ADB on 5555, then a scan for the port
Wireless debugging moved to (the paired TV still trusts this server's key).
Found on a wireless port, adbd is switched to 5555 (`adb.hold`) so the next
Wi-Fi drop keeps it, and the port that answered becomes the TV's.

The scan sweeps 31,000 ports, so it runs at most once per SCAN_EVERY_S for a
TV, and only when the TV refused the connection (it is on the network, the
port is closed): an unplugged TV would wait out a timeout on every port. The
polling loops (screen watch, key service watch) look past the stored port
only as often as that too.

The last failure is kept per TV for Diagnose (core/device_checks.py `adb`).
"""

from __future__ import annotations

import contextlib
import time
from collections.abc import Mapping
from typing import Any

from homeframe.core.logging import get_logger
from homeframe.tv import adb
from homeframe.tv import store as db

log = get_logger(__name__)

#: A TV's port scan runs at most this often (seconds).
SCAN_EVERY_S = 300.0

_now = time.monotonic
_scanned: dict[str, float] = {}
#: The last connect that failed, per TV: what went wrong, said by Diagnose.
_lost: dict[str, str] = {}


def _due(tv_id: str, now: float) -> bool:
    return not tv_id or now - _scanned.get(tv_id, float("-inf")) >= SCAN_EVERY_S


def refused(exc: adb.AdbError) -> bool:
    """The TV answered and turned the port away: it is on, the port moved."""
    return "refused" in str(exc).lower()


def lost(tv_id: str) -> str | None:
    """What the last failed connect to this TV said, or None since it answered."""
    return _lost.get(str(tv_id))


async def target(
    tv: Mapping[str, Any],
    *,
    ip: str | None = None,
    port: int | None = None,
    background: bool = False,
) -> str:
    """A connected ADB target for this TV (a `tvs` row: id, last_ip, adb_port).

    A `port` someone typed is taken as given: no fallback, no hold on 5555.
    `background` (a polling loop)
    tries past the stored port only when a scan is due. Raises `adb.AdbError`
    when the TV does not answer."""
    tv_id = str(tv.get("id") or "")
    ip = ip or tv.get("last_ip")
    if not ip:
        raise adb.AdbError("the TV has not reported an address yet")
    stored = int(tv.get("adb_port") or adb.TCPIP_PORT)
    asked = port is not None
    port = int(port) if asked else stored
    now = _now()
    due = _due(tv_id, now)

    def scan(exc: adb.AdbError) -> bool:
        # A loop's look past the stored port (5555 too) counts as its turn,
        # so a TV that is switched off is not asked twice every poll.
        if background and tv_id:
            _scanned[tv_id] = now
        if not (due and refused(exc)):
            return False
        if tv_id:
            _scanned[tv_id] = now
        log.info("tv_adb_port_scan", tv=tv_id, ip=ip, was=port)
        return True

    try:
        if asked:
            # Exactly that port, not switched to 5555 either: the setup guide
            # goes on sending the address it was given, step after step.
            found = await _typed(ip, port, stored)
        else:
            found = await adb.reach(ip, port, fallback=due or not background, scan=scan)
    except adb.AdbError as exc:
        if tv_id:
            _lost[tv_id] = str(exc)[:300]
        raise
    if tv_id:
        _lost.pop(tv_id, None)
        now_port = adb.port_of(found)
        if now_port != stored or (asked and ip != tv.get("last_ip")):
            db.x("update tvs set last_ip = ?, adb_port = ? where id = ?", ip, now_port, tv_id)
            log.info("tv_adb_port_moved", tv=tv_id, was=stored, now=now_port)
    return found


async def _typed(ip: str, port: int, stored: int) -> str:
    """A typed port, and no scan. Only when it no longer answers and the TV is
    held on 5555 now (another path reached it meanwhile and switched it, as
    the screen watch may in the middle of the setup guide) is 5555 the TV."""
    try:
        return await adb.connect(ip, port)
    except adb.AdbError:
        if stored != adb.TCPIP_PORT or port == adb.TCPIP_PORT:
            raise
        with contextlib.suppress(adb.AdbError):
            return await adb.connect(ip, adb.TCPIP_PORT)
        raise


def forget() -> None:
    """Tests: no scan was run, no TV is lost."""
    _scanned.clear()
    _lost.clear()
