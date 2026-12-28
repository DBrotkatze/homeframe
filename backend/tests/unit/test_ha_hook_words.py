"""The admin says what each of the house's own scripts is for in its language
(#332): `admin.haHooks.hook.<id>` in the admin's catalogs, the English words
being HOOKS' own (the server still sends them, for a hook a catalog lacks)."""

from __future__ import annotations

import json
from pathlib import Path

from homeframe.ha.hooks import HOOKS

ROOT = Path(__file__).resolve().parents[3]


def test_every_hook_is_in_the_admins_catalogs() -> None:
    catalog = json.loads((ROOT / "frontend/src/i18n/en/admin/haHooks.json").read_text())
    words = {key: value for key, value in catalog.items() if key.startswith("admin.haHooks.hook.")}
    want = {f"admin.haHooks.hook.{hook}": label for hook, label in HOOKS.items()}
    assert words == want, "en/admin/haHooks.json: write the hooks' words from ha/hooks.py HOOKS"
    for lang in ("ar", "de"):
        translated = json.loads((ROOT / f"frontend/src/i18n/{lang}/admin/haHooks.json").read_text())
        missing = sorted(set(want) - set(translated))
        assert missing == [], f"{lang}/admin/haHooks.json misses hook words"
