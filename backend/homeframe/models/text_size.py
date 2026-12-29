"""Larger text: how big a screen draws its words, for a screen and for a person.

Three steps, not a slider: a step is something a person can name ("larger")
and a board can be checked at (the crawl's FIT runs at each step). The
runtime turns a step into a multiplier on the type tokens only (runtime
text-size.js): geometry, touch targets and the display figures stay as the
screen's profile made them, and what no longer fits is shed by the fit
ladder's tiers (core/fit.js), never clipped.

Who decides, most particular first: a person's own step on a screen that is
theirs (a signed-in phone), else the screen's. A phone also multiplies by
the text size its OS asks for.
"""

from __future__ import annotations

from typing import Literal

TextSize = Literal["standard", "large", "larger"]

#: The multiplier each step puts on the type tokens. Kept beside the runtime's
#: copy (frontend/src/runtime/text-size.js TEXT_SCALES); a test pins the two.
TEXT_SCALES: dict[str, float] = {"standard": 1.0, "large": 1.2, "larger": 1.4}


def at_least(step: str | None, floor: str | None) -> str:
    """The larger of a screen's step and the house's (#358: the house's is
    the least every screen draws at). Unknown steps count as standard."""
    order = list(TEXT_SCALES)
    a = step if step in TEXT_SCALES else "standard"
    b = floor if floor in TEXT_SCALES else "standard"
    return a if order.index(a) >= order.index(b) else b
