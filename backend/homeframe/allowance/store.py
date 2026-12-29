"""Where the allowances live: three records in the config collection.

The config collection is the one the backup exports whole, as the chores'
records are (chores/store.py), so a restore brings the minutes back with the
points they were bought with.

- `allowance` — what the admin wrote (`AllowanceSetup`).
- `allowance_days` — the last fortnight, per day, per person, per kind: the
  seconds used (`used`) and the grown-up who opened the "chores first" gate
  (`gate`), if one did.
- `allowance_ledger` — every minute added: rewards, overrides, adjustments.
  Capped at `LEDGER_KEEP` entries, oldest first: nothing carries over from
  one day to the next, so an old entry changes no total.
"""

from __future__ import annotations

from typing import Any

from homeframe.allowance.model import AllowanceEntry, AllowanceSetup
from homeframe.core.logging import get_logger
from homeframe.storage.json_store import JsonCollection, RecordNotFound, StorageError

log = get_logger(__name__)

SETUP_ID = "allowance"
DAYS_ID = "allowance_days"
LEDGER_ID = "allowance_ledger"

DAYS_KEEP = 14
LEDGER_KEEP = 2000


class AllowanceStore:
    def __init__(self, collection: JsonCollection) -> None:
        self._col = collection

    def _read(self, record_id: str) -> dict[str, Any]:
        try:
            return self._col.get(record_id)
        except RecordNotFound:
            return {}
        except StorageError as exc:
            log.error("allowance_record_unreadable", record=record_id, error=str(exc))
            return {}

    def setup(self) -> AllowanceSetup:
        record = self._read(SETUP_ID)
        try:
            return AllowanceSetup.model_validate(
                {key: record[key] for key in AllowanceSetup.model_fields if key in record})
        except ValueError as exc:
            log.error("allowance_setup_invalid", error=str(exc))
            return AllowanceSetup()

    def save_setup(self, setup: AllowanceSetup) -> AllowanceSetup:
        self._col.put(SETUP_ID, setup.model_dump(mode="json"))
        return setup

    def days(self) -> dict[str, Any]:
        record = self._read(DAYS_ID)
        days = record.get("days")
        return dict(days) if isinstance(days, dict) else {}

    def save_days(self, days: dict[str, Any]) -> None:
        kept = sorted(days)[-DAYS_KEEP:]
        self._col.put(DAYS_ID, {"days": {day: days[day] for day in kept}})

    def ledger(self) -> list[AllowanceEntry]:
        entries = []
        for raw in self._read(LEDGER_ID).get("entries") or []:
            try:
                entries.append(AllowanceEntry.model_validate(raw))
            except ValueError:
                log.warning("allowance_entry_skipped", entry=str(raw)[:120])
        return entries

    def append(self, entry: AllowanceEntry) -> None:
        entries = [*self.ledger(), entry][-LEDGER_KEEP:]
        self._col.put(LEDGER_ID, {"entries": [e.model_dump(mode="json") for e in entries]})
