"""Homeframe's own nightly backup (#359): the admin's export, kept on a clock.

The download under Settings → Backups is a backup only if somebody remembers
to make one, and the host's volume copy (deploy/homeframe-backup.timer) is set
up outside Homeframe, where the admin cannot see whether it runs. So the
server makes its own: once a day at the hour set (03:00 as it comes), the same
file a download is (api/backup.py `build_export`: every record but accounts,
keys and credentials), written to `backups/` in the data volume, 0600, the
last seven kept. Settings → Backups says when the next one is, which ones are
kept, and the last backup of either kind; each kept copy downloads as the
file it is, and restores like any other.

It is a copy in the same volume, so it saves a house from a bad change or a
bad restore, not from a lost disk: the volume copy is still how a backup
leaves the machine (docs/BACKUP-AND-RESTORE.md), and Backups says so.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from homeframe.core.logging import get_logger

log = get_logger(__name__)

#: As it comes: on, at three in the morning, a week of copies.
DEFAULTS: dict[str, Any] = {"enabled": True, "at": "03:00"}
KEEP = 7
#: How often the clock is looked at, and the first look after a start.
EVERY_S = 600.0
FIRST_S = 120.0

_NAME = re.compile(r"^homeframe-backup-(\d{4}-\d{2}-\d{2})\.json$")
_AT = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


def folder(ctx: Any) -> Path:
    return Path(ctx.settings.data_dir) / "backups"


def _settings_file(ctx: Any) -> Path:
    return folder(ctx) / "schedule.json"


def settings(ctx: Any) -> dict[str, Any]:
    """On or off, and the hour; the defaults for a file that is missing or wrong."""
    try:
        raw = json.loads(_settings_file(ctx).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return dict(DEFAULTS)
    enabled = raw.get("enabled") if isinstance(raw.get("enabled"), bool) else DEFAULTS["enabled"]
    at = raw.get("at")
    if not (isinstance(at, str) and _AT.match(at)):
        at = DEFAULTS["at"]
    return {"enabled": enabled, "at": at}


def save_settings(ctx: Any, *, enabled: bool, at: str) -> dict[str, Any]:
    if not _AT.match(at):
        raise ValueError("A time like 03:00")
    path = _settings_file(ctx)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"enabled": enabled, "at": at}), encoding="utf-8")
    os.replace(tmp, path)
    return settings(ctx)


def copies(ctx: Any) -> list[dict[str, Any]]:
    """The kept copies, newest first: the file's name, its day, when it was
    written and its size."""
    out: list[dict[str, Any]] = []
    try:
        entries = list(folder(ctx).iterdir())
    except OSError:
        return []
    for path in entries:
        match = _NAME.match(path.name)
        if not match:
            continue
        try:
            stat = path.stat()
        except OSError:
            continue
        out.append({
            "name": path.name,
            "day": match.group(1),
            "at": datetime.fromtimestamp(stat.st_mtime).astimezone().isoformat(),
            "size": stat.st_size,
        })
    return sorted(out, key=lambda copy: copy["day"], reverse=True)


def read_copy(ctx: Any, name: str) -> dict[str, Any] | None:
    """One kept copy, by its own name only (never a path)."""
    if not _NAME.match(name):
        return None
    try:
        return json.loads((folder(ctx) / name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def make_copy(ctx: Any, now: datetime | None = None) -> Path:
    """Write today's copy (replacing one already written today) and keep the
    last `KEEP`."""
    from homeframe.api.backup import build_export

    now = now or datetime.now().astimezone()
    target = folder(ctx)
    target.mkdir(parents=True, exist_ok=True)
    os.chmod(target, 0o700)
    path = target / f"homeframe-backup-{now.date().isoformat()}.json"
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        json.dump(build_export(ctx), handle)
    os.replace(tmp, path)
    for old in copies(ctx)[KEEP:]:
        try:
            (target / old["name"]).unlink()
        except OSError:
            pass
    ctx.audit.record(actor="homeframe", action="backup.auto", target=path.name)
    log.info("auto_backup_written", file=path.name)
    return path


def _today_at(now: datetime, at: str) -> datetime:
    hours, minutes = (int(part) for part in at.split(":"))
    return now.replace(hour=hours, minute=minutes, second=0, microsecond=0)


def due(ctx: Any, now: datetime) -> bool:
    """On, past today's hour, and no copy for today yet."""
    chosen = settings(ctx)
    if not chosen["enabled"] or now < _today_at(now, chosen["at"]):
        return False
    return not any(copy["day"] == now.date().isoformat() for copy in copies(ctx))


def next_at(ctx: Any, now: datetime) -> str | None:
    """When the next copy is made, or None while it is off."""
    chosen = settings(ctx)
    if not chosen["enabled"]:
        return None
    when = _today_at(now, chosen["at"])
    if now >= when and not due(ctx, now):
        when = _today_at(now + timedelta(days=1), chosen["at"])
    elif now >= when:
        # Due now: made within the next look at the clock.
        when = now + timedelta(seconds=EVERY_S)
    return when.isoformat()


def _last_download(ctx: Any) -> dict[str, Any] | None:
    """The last backup somebody downloaded (Activity's `backup.export`)."""
    from homeframe.api.activity import actor_name

    for entry in ctx.audit.tail(500):
        if entry.get("action") == "backup.export" and entry.get("outcome", "ok") == "ok":
            return {"at": entry.get("at"), "by_name": actor_name(ctx, entry.get("actor"))}
    return None


def describe(ctx: Any, now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now().astimezone()
    kept = copies(ctx)
    return {
        **settings(ctx),
        "keep": KEEP,
        "next_at": next_at(ctx, now),
        "copies": kept,
        "last_copy": kept[0] if kept else None,
        "last_download": _last_download(ctx),
    }


async def run(ctx: Any, every: float = EVERY_S, first: float = FIRST_S) -> None:
    await asyncio.sleep(first)
    while True:
        try:
            if due(ctx, datetime.now().astimezone()):
                await asyncio.to_thread(make_copy, ctx)
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 - the next look tries again
            log.exception("auto_backup_failed")
        await asyncio.sleep(every)
