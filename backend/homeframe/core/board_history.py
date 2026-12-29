"""A board's history in words (#359): who published each version and what it
changed, and one version drawn before it is put back.

The versions are the store's snapshots (storage/dashboards.py); who published
each is kept beside its snapshot (`version_notes`), and what it changed is the
same comparison an assistant's proposal is checked with (core/board_proposals.py
`diff`): the tiles added, taken off, moved, resized, hidden, shown, pinned and
unpinned, by label. A version from before who-published was kept says nobody,
not a guess.
"""

from __future__ import annotations

from typing import Any

from homeframe.core import board_proposals
from homeframe.core.logging import get_logger
from homeframe.models.dashboard import Dashboard, collect_entity_ids

log = get_logger(__name__)

#: The tile changes a line says, in the order it says them.
_KINDS = ("added", "copied", "removed", "moved", "resized", "hidden", "shown", "pinned", "unpinned")


def who(ctx: Any, actor: str | None) -> str | None:
    """The name of whoever published a version, as Activity says it; None for nobody known."""
    if not actor:
        return None
    if actor == "publish-watch":
        return "Homeframe"
    from homeframe.api.activity import actor_name

    name = actor_name(ctx, actor)
    return None if name == "Somebody" else name


def changes(before: Dashboard | None, after: Dashboard) -> dict[str, Any]:
    """What `after` changed from `before`, by tile label, with the count; a
    first version changed nothing yet (it is where the board started)."""
    if before is None:
        return {"first": True, "count": 0}
    try:
        said = board_proposals.diff(board_proposals.content(before), board_proposals.content(after))
    except Exception:  # noqa: BLE001 - a line is never worth a failed history
        log.warning("board_history_diff_failed", board=after.id, version=after.version)
        said = {"count": 0}
    out: dict[str, Any] = {kind: said.get(kind) or [] for kind in _KINDS}
    out["resized"] = [item["tile"] if isinstance(item, dict) else item for item in out["resized"]]
    shapes = {shape: said[shape] for shape in ("phone", "tablet", "tv") if said.get(shape)}
    if shapes:
        out["shapes"] = shapes
    if (before.name or "") != (after.name or ""):
        out["renamed"] = {"from": before.name, "to": after.name}
    # Anything else (its look, its night, its settings) is said as "settings".
    out["settings"] = _settings_changed(before, after)
    out["count"] = int(said.get("count") or 0) + (1 if "renamed" in out else 0) + (
        1 if out["settings"] else 0
    )
    return out


#: Never a change of their own: they move with every save and publish.
_BOOKKEEPING = {"version", "revision", "updated_at", "schema_version", "name", "arrange", "pages"}


def _settings_changed(before: Dashboard, after: Dashboard) -> bool:
    was = before.model_dump(mode="json", exclude=_BOOKKEEPING)
    now = after.model_dump(mode="json", exclude=_BOOKKEEPING)
    if was != now:
        return True
    # The window's settings besides its tiles (said above).
    return _window_rest(before) != _window_rest(after)


def _window_rest(board: Dashboard) -> dict[str, Any]:
    config = board_proposals.window_config(board) or {}
    return {key: value for key, value in config.items() if key != "tiles"}


def versions(ctx: Any, dashboard_id: str) -> list[dict[str, Any]]:
    """Every kept version, newest first: its number, when, its name, who
    published it and what it changed from the one before it."""
    kept = ctx.dashboards.list_versions(dashboard_id)
    notes = ctx.dashboards.version_notes(dashboard_id)
    published = ctx.dashboards.get_published(dashboard_id)
    live = published.version if published is not None else None
    out: list[dict[str, Any]] = []
    # Oldest first, so each is compared with the one kept before it.
    ordered = sorted(kept, key=lambda board: board.version)
    for index, board in enumerate(ordered):
        note = notes.get(board.version, {})
        out.append({
            "version": board.version,
            "updated_at": board.updated_at,
            "name": board.name,
            "by": note.get("by"),
            "by_name": who(ctx, note.get("by")),
            "restored_from": note.get("restored_from"),
            "live": board.version == live,
            "changes": changes(ordered[index - 1] if index else None, board),
        })
    out.reverse()
    return out


def preview(ctx: Any, dashboard_id: str, version: int) -> dict[str, Any] | None:
    """One version as the framed preview draws it, and what putting it back
    would change on the screens now; None when it is not kept."""
    snapshot = ctx.dashboards.get_version(dashboard_id, version)
    if snapshot is None:
        return None
    drawn = snapshot.model_dump(mode="json", include={"arrange", "named_pages"})
    now = ctx.dashboards.get_published(dashboard_id)
    note = ctx.dashboards.version_notes(dashboard_id).get(version, {})
    return {
        "version": snapshot.version,
        "name": snapshot.name,
        "updated_at": snapshot.updated_at,
        "by": note.get("by"),
        "by_name": who(ctx, note.get("by")),
        "window": board_proposals.window_config(snapshot),
        "arrange": drawn.get("arrange"),
        "named_pages": drawn.get("named_pages"),
        "entity_ids": sorted(collect_entity_ids(snapshot)),
        "profile_id": snapshot.profile_id,
        # Rolling back over what the screens show now: the same comparison, the other way.
        "rollback_changes": (
            changes(now, snapshot) if now is not None else {"first": True, "count": 0}
        ),
    }
