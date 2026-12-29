"""One named page on an e-ink display, and the page turn's floor (#353):
eink/data.py `named_lists(only=)`, eink/render.py `render_paged`,
eink/models.py `page_floor` and `EinkDisplay.turn_minutes`."""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta

import pytest

from homeframe.eink import render as render_module
from homeframe.eink import sports
from homeframe.eink.data import named_lists
from homeframe.eink.face import sample_face
from homeframe.eink.models import (
    MIN_PAGE_MINUTES,
    MIN_PAGE_MINUTES_GRAYS,
    EinkDisplay,
    page_floor,
)
from homeframe.eink.pages import PageState, turn
from homeframe.eink.render import Spec, render, render_paged
from tests.unit.test_eink_named_pages_sports import (
    CAMERA,
    CONFIG,
    HEATING,
    KITCHEN,
    LAMP,
    NOW,
    SPORTS,
    STATES,
    VIEW,
)

PAGES = [
    {"id": "home", "name": "Home", "tiles": [KITCHEN, HEATING]},
    {"id": "game", "name": "Game day", "tiles": [SPORTS]},
    {"id": "kids", "name": "Kids", "tiles": [LAMP]},
    {"id": "yard", "name": "Yard", "tiles": [CAMERA]},
]
LOCKED = {**CONFIG, "locks": {"entities": ["lock.front", "lock.back"]}}


def _lists(only: str | None):
    teams = sports.lines(VIEW, NOW, True, "en-US")
    return named_lists(STATES, LOCKED, PAGES, "en-US", NOW, teams, only=only)


def test_one_page_is_that_page_alone_with_what_wants_a_look_elsewhere() -> None:
    (kids,) = _lists("kids")
    assert kids.name == "Kids"
    # Its own lamp, and the open door and the live game from the other pages:
    # a display that shows one page never hides an open door.
    assert [line.label for line in kids.states] == ["Front door", "Kraken vs PHI", "Kids' lamp"]
    # Nothing from home that is calm (the kitchen lights, the heating, the locked back door).
    assert not {"Kitchen lights", "Heating"} & {line.label for line in kids.states}


def test_the_first_page_alone_is_home_as_it_is_in_turn() -> None:
    (home,) = _lists("home")
    assert home == _lists(None)[0]


def test_a_page_with_nothing_of_its_own_is_still_the_page_asked_for() -> None:
    (yard,) = _lists("yard")
    assert yard.name == "Yard"
    assert [line.label for line in yard.states] == ["Front door", "Kraken vs PHI"]


@pytest.mark.parametrize("only", [None, "", "gone"])
def test_no_page_or_one_the_board_no_longer_has_is_every_page_in_turn(only) -> None:
    assert [n.name for n in _lists(only)] == ["Home", "Game day", "Kids"]


class _Seen:
    """The words a picture draws, where (render.Canvas.text, recorded)."""

    def __init__(self, monkeypatch) -> None:
        self.texts: list[tuple[tuple[float, float], str]] = []
        original = render_module.Canvas.text

        def text(canvas, xy, value, *args, **kwargs):
            self.texts.append((tuple(xy), str(value)))
            return original(canvas, xy, value, *args, **kwargs)

        monkeypatch.setattr(render_module.Canvas, "text", text)

    def words(self) -> list[str]:
        return [value for _xy, value in self.texts]


def test_a_display_on_one_page_draws_that_page_under_its_name(monkeypatch) -> None:
    (kids,) = _lists("kids")
    face = replace(sample_face(NOW), named=[kids], states=kids.states)
    spec = Spec(800, 480, 2)
    image, count = render_paged(face, spec)
    # One page: nothing to turn.
    assert count == 1
    # The picture sent is the page drawn by hand under its name; what that draws is on the glass.
    seen = _Seen(monkeypatch)
    expected = render(replace(face, page=(0, 1), list_name="Kids"), spec)
    assert image.tobytes() == expected.tobytes()
    # No "1/3" on the heading.
    assert not any("/" in w and w.replace("/", "").isdigit() for w in seen.words())
    # Its name is the heading, and its lines are on the glass, inside it.
    assert "KIDS" in seen.words()
    for label in ("Kids' lamp", "Front door", "Kraken vs PHI"):
        spots = [xy for xy, value in seen.texts if value == label]
        assert spots, label
        assert all(0 <= x < spec.width and 0 <= y < spec.height for x, y in spots), (label, spots)
    assert "Kitchen lights" not in seen.words()
    assert "HOME" not in seen.words()
    # Not the board's home page.
    every = _lists(None)
    home = render_paged(replace(sample_face(NOW), named=every, states=every[0].states), spec)
    assert home[1] == 3 and home[0].tobytes() != image.tobytes()


def test_a_page_with_nothing_of_its_own_says_its_name_on_a_small_panel(monkeypatch) -> None:
    (yard,) = _lists("yard")
    face = replace(sample_face(NOW), named=[yard], states=yard.states)
    seen = _Seen(monkeypatch)
    _image, count = render_paged(face, Spec(480, 800, 2))
    assert count == 1 and "YARD" in seen.words()


# --- the page turn's floor ------------------------------------------------------


def _display(**extra) -> EinkDisplay:
    return EinkDisplay(id="hall", name="Hall", protocol="esphome", model="waveshare_75_esp32",
                       width=800, height=480, **extra)


def test_a_page_never_turns_on_its_own_faster_than_the_panel_can_take() -> None:
    assert page_floor(2) == MIN_PAGE_MINUTES == 15
    assert page_floor(4) == page_floor(16) == MIN_PAGE_MINUTES_GRAYS == 30
    assert _display().turn_minutes == 30  # the default, untouched
    assert _display(page_minutes=0).turn_minutes == 0  # never
    # A record kept from before the floor: used at the floor, not faster.
    assert _display(page_minutes=5).turn_minutes == 15
    assert _display(page_minutes=15, levels=4).turn_minutes == 30
    assert _display(page_minutes=120, levels=16).turn_minutes == 120
    assert _display().public()["page_floor"] == 15
    assert _display(levels=16).public()["page_floor"] == 30


def test_a_display_set_below_the_floor_waits_for_the_floor() -> None:
    display = _display(page_minutes=1)
    start = datetime(2026, 12, 29, 9, 0)
    state = turn(PageState(0, 3, start), pressed=False, minutes=display.turn_minutes,
                 now=start + timedelta(minutes=14))
    assert state.index == 0
    state = turn(state, pressed=False, minutes=display.turn_minutes,
                 now=start + timedelta(minutes=15))
    assert state.index == 1
    # A press still turns it at once.
    assert turn(state, pressed=True, minutes=display.turn_minutes,
                now=start + timedelta(minutes=15, seconds=30)).index == 2


def test_a_named_page_is_a_page_id() -> None:
    assert _display(named_page="kids").named_page == "kids"
    with pytest.raises(ValueError):
        _display(named_page="Not an id!")
