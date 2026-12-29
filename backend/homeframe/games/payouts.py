"""What a finished Kids' quiz pays a kid, through the existing ledgers.

Points go into the chores ledger (`ChoreService.game_points`, kind "game"),
capped per day; TV minutes into the screen-time ledger as a reward's do
(`AllowanceService.grant`, source "reward"), once a day for a quiz passed.
Only a household child earns anything: never a guest, never a grown-up.
Every payout names the grown-up who set the amounts (games settings
`set_by`); with nobody named, nothing pays.
"""

from __future__ import annotations

from typing import Any

from homeframe.core.logging import get_logger
from homeframe.games import store

log = get_logger(__name__)

#: How the ledgers name it (the admin's history, the chart's recent list).
LABEL = "Kids' quiz"


def pay(ctx: Any, session_id: str, kids: dict[str, str],
        results: dict[str, dict[str, int]]) -> dict[str, dict[str, int]]:
    """`kids`: player id -> person id of each household child who played.
    Answers player id -> {points, minutes} actually given."""
    setup = store.settings(ctx)
    if not setup.pays or not setup.set_by:
        return {}
    paid: dict[str, dict[str, int]] = {}
    for player, person in kids.items():
        result = results.get(player) or {}
        right, count = int(result.get("right") or 0), int(result.get("count") or 0)
        given = {"points": 0, "minutes": 0}
        if setup.points_per_right and right:
            try:
                from homeframe.chores.service import chores_of

                given["points"] = chores_of(ctx).game_points(
                    person, right * setup.points_per_right, cap=setup.daily_points,
                    label=LABEL, ref=session_id, approver=setup.set_by)
            except Exception as exc:  # noqa: BLE001 - a ledger that fails pays nothing
                log.warning("games_points_failed", error=str(exc))
        if setup.tv_minutes and count and right * 100 >= setup.pass_percent * count:
            given["minutes"] = _minutes(ctx, person, setup.tv_minutes, session_id, setup.set_by)
        if given["points"] or given["minutes"]:
            paid[player] = given
            log.info("games_paid", session=session_id, points=given["points"],
                     minutes=given["minutes"])
    return paid


def _minutes(ctx: Any, person: str, minutes: int, session_id: str, approver: str) -> int:
    try:
        from homeframe.allowance.service import allowance_of

        service = allowance_of(ctx)
        today = service.now().date().isoformat()
        if any(e.get("by", "").startswith("game:") and e.get("day") == today
               for e in service.ledger(person=person, kind="tv", limit=200)):
            return 0  # once a day
        service.grant(person, "tv", minutes, source="reward", by=f"game:{session_id}",
                      approved_by=approver, ref=session_id, label=LABEL)
        return minutes
    except Exception as exc:  # noqa: BLE001 - no screen time set up: nothing given
        log.warning("games_minutes_failed", error=str(exc))
        return 0
