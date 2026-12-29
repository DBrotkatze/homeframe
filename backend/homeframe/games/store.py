"""Where the game settings live: one record, `games`, in the config collection
(the one a backup exports whole, beside the chores it pays into)."""

from __future__ import annotations

from homeframe.core.logging import get_logger
from homeframe.games.model import GameSettings
from homeframe.storage.json_store import RecordNotFound, StorageError

log = get_logger(__name__)

RECORD_ID = "games"


def _collection(ctx):
    from homeframe.ha.config import CONFIG_COLLECTION, HA_SCHEMA_VERSION

    return ctx.store.collection(CONFIG_COLLECTION, current_version=HA_SCHEMA_VERSION)


def settings(ctx) -> GameSettings:
    try:
        record = _collection(ctx).get(RECORD_ID)
    except RecordNotFound:
        return GameSettings()
    except StorageError as exc:
        log.error("games_settings_unreadable", error=str(exc))
        return GameSettings()
    try:
        return GameSettings.model_validate(
            {k: record[k] for k in GameSettings.model_fields if k in record})
    except ValueError as exc:
        log.error("games_settings_invalid", error=str(exc))
        return GameSettings()


def save(ctx, value: GameSettings) -> GameSettings:
    _collection(ctx).put(RECORD_ID, value.model_dump(mode="json"))
    return value
