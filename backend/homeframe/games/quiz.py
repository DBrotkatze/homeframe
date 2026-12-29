"""Kids' quiz: spelling and math at a level, each child at their own pace.

Every player gets their own questions on their own phone, at their own level
(the one a grown-up set for them, games settings; else the level picked when
the game was set up), so a seven-year-old and a ten-year-old play together.
The shared screen shows how far each has got and how many are right; never a
question or an answer of anybody's.

A question is multiple choice, four buttons: a sum ("7 + 5") or a word to
spell, said aloud by the phone. A finished quiz can pay a kid chore points or
TV minutes (payouts.py), as the house set it up.
"""

from __future__ import annotations

import random
from typing import Any

from homeframe.games import spelling
from homeframe.games.contract import Game, Manifest, Seat, Table, choices

LEVELS = (1, 2, 3, 4)


def math_question(level: int, rng: random.Random) -> dict[str, Any]:
    """`{"kind": "math", "a", "op", "b", "options", "answer"}` at `level`:
    1 adding and taking away within 10, 2 within 100, 3 the times tables,
    4 dividing and bigger tables."""
    level = max(1, min(4, level))
    if level == 1:
        a, b = rng.randint(0, 10), rng.randint(0, 10)
        op = rng.choice("+-")
        if op == "-" and b > a:
            a, b = b, a
        if op == "+" and a + b > 10:
            b = rng.randint(0, 10 - a)
    elif level == 2:
        op = rng.choice("+-")
        a, b = rng.randint(10, 99), rng.randint(1, 99)
        if op == "-" and b > a:
            a, b = b, a
        if op == "+" and a + b > 100:
            b = rng.randint(1, 100 - a)
    elif level == 3:
        op, a, b = "×", rng.randint(2, 10), rng.randint(1, 10)
    else:
        op = rng.choice("×÷")
        a, b = rng.randint(3, 12), rng.randint(2, 12)
        if op == "÷":
            a = a * b
    right = {"+": a + b, "-": a - b, "×": a * b, "÷": a // b if b else 0}[op]
    near = [right + d for d in (1, -1, 2, -2, 10, -10, 3, 5)]
    if op in "×÷":
        near = [right + b, right - b, *near] if op == "×" else near
    wrong = [n for n in near if n >= 0]
    rng.shuffle(wrong)
    options = choices(rng, right, wrong)
    return {"kind": "math", "a": a, "op": op, "b": b, "options": options,
            "answer": options.index(right)}


class KidsQuiz(Game):
    manifest = Manifest(
        id="quiz", min_players=1, guests=True, pays=True,
        options={"subject": ("both", "math", "spelling"), "count": (10, 5, 15),
                 "level": (2, 1, 3, 4)},
    )

    # --- the rules ------------------------------------------------------------

    def start(self, table: Table, now: float) -> dict[str, Any]:
        options = dict(table.options)
        words = spelling.language_of(table.language)
        if options["subject"] == "spelling" and words is None:
            # No word list in this language: math, said so on the screen.
            options["subject"] = "math"
        state = {"options": options, "words": words, "players": {}, "ended": False,
                 "seed": table.rng.randrange(1 << 30)}
        for seat in table.players:
            self.join(state, seat, now)
        return state

    def join(self, state: dict[str, Any], seat: Seat, now: float) -> None:
        if seat.id in state["players"]:
            return
        level = seat.level if seat.level in LEVELS else state["options"]["level"]
        me = {"level": level, "kid": seat.kid, "n": 0, "right": 0, "asked": 0,
              "last": None, "q": None, "seen": []}
        state["players"][seat.id] = me
        self._next(state, seat.id)

    def _rng(self, state: dict[str, Any], player: str) -> random.Random:
        me = state["players"][player]
        return random.Random(f"{state['seed']}:{player}:{me['n']}")  # noqa: S311

    def _next(self, state: dict[str, Any], player: str) -> None:
        me = state["players"][player]
        if me["n"] >= state["options"]["count"]:
            me["q"] = None
            return
        rng = self._rng(state, player)
        subject = state["options"]["subject"]
        if subject == "both":
            subject = "spelling" if state["words"] and me["n"] % 2 else "math"
        q = None
        if subject == "spelling" and state["words"]:
            q = spelling.question(state["words"], me["level"], rng, set(me["seen"]))
            if q:
                me["seen"].append(q["word"])
        me["q"] = q or math_question(me["level"], rng)
        me["n"] += 1

    def play(self, state: dict[str, Any], player: str, move: dict[str, Any],
             now: float) -> bool:
        me = state["players"].get(player)
        if me is None or state["ended"] or me["q"] is None:
            return False
        choice, n = move.get("choice"), move.get("n")
        # `n`: the question this tap was for; a late second tap answers nothing.
        if not isinstance(choice, int) or isinstance(choice, bool) or n != me["n"]:
            return False
        q = me["q"]
        if not 0 <= choice < len(q["options"]):
            return False
        right = choice == q["answer"]
        me["asked"] += 1
        me["right"] += int(right)
        me["last"] = {"right": right, "answer": q["options"][q["answer"]]}
        self._next(state, player)
        return True

    def advance(self, state: dict[str, Any], now: float) -> bool:
        """The screen's End: the quiz is over for everyone, with what they have."""
        if state["ended"]:
            return False
        state["ended"] = True
        return True

    def over(self, state: dict[str, Any]) -> bool:
        if state["ended"]:
            return True
        players = state["players"].values()
        return bool(players) and all(p["q"] is None for p in players)

    def scores(self, state: dict[str, Any]) -> dict[str, int]:
        return {pid: p["right"] for pid, p in state["players"].items()}

    def results(self, state: dict[str, Any]) -> dict[str, dict[str, int]]:
        return {pid: {"right": p["right"], "asked": p["asked"],
                      "count": state["options"]["count"]}
                for pid, p in state["players"].items()}

    # --- the views ---------------------------------------------------------------

    def shared(self, state: dict[str, Any], now: float) -> dict[str, Any]:
        count = state["options"]["count"]
        return {
            "subject": state["options"]["subject"],
            "count": count,
            "players": {pid: {"done": p["q"] is None, "asked": p["asked"],
                              "right": p["right"], "level": p["level"]}
                        for pid, p in state["players"].items()},
        }

    def private(self, state: dict[str, Any], player: str, now: float) -> dict[str, Any]:
        me = state["players"].get(player)
        if me is None:
            return {}
        out: dict[str, Any] = {"count": state["options"]["count"], "right": me["right"],
                               "asked": me["asked"], "level": me["level"], "last": me["last"]}
        q = me["q"]
        if q is not None and not state["ended"]:
            shown = {k: v for k, v in q.items() if k not in ("answer", "word")}
            if q["kind"] == "spell":
                # Said aloud on this phone only (the browser's speech): never on the shared screen.
                shown["say"] = q["word"]
                shown["lang"] = state["words"]
            out["q"] = {**shown, "n": me["n"]}
        return out
