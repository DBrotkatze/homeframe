"""The Kids' quiz's spelling words, and believable ways to get them wrong.

Word lists of everyday words at four levels, in the languages the quiz spells
in (US English and German; any other house language gets math only). A
question shows the word spelled right among three misspellings made from it
by the mistakes children really make: a letter doubled or not, two letters
swapped, a vowel for another, the language's own traps (ie/ei, ph/f; ß/ss,
k/ck). The phone says the word aloud (the browser's own speech), and the
shared screen never shows it. Ours, written for Homeframe: no word list or puzzle of anybody else's.
"""

from __future__ import annotations

import random

WORDS: dict[str, dict[int, tuple[str, ...]]] = {
    "en": {
        1: ("cat", "dog", "sun", "hat", "fish", "tree", "book", "milk", "frog", "duck",
            "cake", "ball", "star", "ship", "bird", "home", "jump", "rain", "sock", "bell"),
        2: ("apple", "happy", "water", "little", "friend", "school", "garden", "yellow",
            "mother", "house", "rabbit", "pencil", "flower", "window", "people", "again",
            "because", "before", "family", "purple"),
        3: ("beautiful", "different", "important", "together", "remember", "surprise",
            "question", "favorite", "library", "calendar", "February", "tomorrow",
            "neighbor", "separate", "knowledge", "minute", "believe", "science", "island",
            "weird"),
        4: ("necessary", "rhythm", "accommodate", "conscience", "embarrass", "occasionally",
            "definitely", "privilege", "recommend", "guarantee", "maintenance", "environment",
            "government", "independent", "restaurant", "temperature", "vacuum", "millennium",
            "mischievous", "especially"),
    },
    "de": {
        1: ("Hund", "Katze", "Haus", "Baum", "Ball", "Buch", "Maus", "Fisch", "Sonne", "Mond",
            "Hut", "Tisch", "Blume", "Auto", "Milch", "Brot", "Vogel", "Kuh", "Bett", "Ente"),
        2: ("Schule", "Freund", "Wasser", "Garten", "Fenster", "Apfel", "Mutter", "Vater",
            "Familie", "Kuchen", "Hase", "Bleistift", "lustig", "schnell", "gelb", "Straße",
            "Zimmer", "Himmel", "Wetter", "Winter"),
        3: ("Geburtstag", "Bibliothek", "Kalender", "Geschichte", "Frühstück", "Fahrrad",
            "Maschine", "Nachbar", "Überraschung", "wahrscheinlich", "Gesicht", "Erdbeere",
            "Schmetterling", "Kühlschrank", "Zahnbürste", "Spaziergang", "Theater",
            "Wörterbuch", "Abenteuer", "Brille"),
        4: ("Persönlichkeit", "Entschuldigung", "Verantwortung", "Gleichgewicht",
            "Geschwindigkeit", "Schwierigkeit", "Temperatur", "Atmosphäre", "Labyrinth",
            "Katastrophe", "Philosophie", "Medaille", "Reparatur", "Rhythmus", "Ingenieur",
            "Krokodil", "Diskussion", "interessant", "Zucchini", "Mannschaft"),
    },
}

VOWELS = "aeiou"
#: A vowel a child writes for another.
_VOWEL_FOR = {"a": "e", "e": "i", "i": "e", "o": "u", "u": "o"}
#: Each language's own traps: (right, wrong), both ways where it reads true.
_TRAPS: dict[str, tuple[tuple[str, str], ...]] = {
    "en": (("ie", "ei"), ("ei", "ie"), ("ph", "f"), ("c", "k"), ("ck", "k"), ("ou", "ow"),
           ("y", "ie"), ("tion", "shun"), ("ss", "s"), ("ea", "ee"), ("ture", "cher"),
           ("igh", "i"), ("wh", "w"), ("kn", "n")),
    "de": (("ie", "i"), ("ß", "ss"), ("ä", "e"), ("ü", "u"), ("ö", "o"), ("tz", "z"),
           ("ck", "k"), ("eu", "oi"), ("ei", "ai"), ("v", "f"), ("th", "t"), ("ph", "f"),
           ("sch", "sh"), ("h", "")),
}


def language_of(tag: str) -> str | None:
    """The word list for a language tag: "en-GB" spells as "en"; None: none."""
    base = (tag or "").split("-")[0].lower()
    return base if base in WORDS else None


def _keep_case(word: str, wrong: str) -> str:
    return wrong[:1].upper() + wrong[1:] if word[:1].isupper() else wrong


def misspellings(word: str, language: str, rng: random.Random) -> list[str]:
    """Every misspelling the rules make of `word`, shuffled; never the word."""
    low = word.lower()
    found: set[str] = set()
    for right, wrong in _TRAPS.get(language, ()):
        at = low.find(right)
        if at >= 0:
            found.add(low[:at] + wrong + low[at + len(right):])
    for i in range(1, len(low)):
        a, b = low[i - 1], low[i]
        if a == b:
            found.add(low[:i] + low[i + 1:])                       # undouble
        elif b.isalpha():
            found.add(low[:i + 1] + b + low[i + 1:])               # double ("doog", "dogg")
        if i >= 2 and a != b:
            found.add(low[:i - 1] + b + a + low[i + 1:])           # swap, never the first
    # A vowel for another makes real words of short ones ("sun", "son"): long words only.
    if len(low) > 4:
        for i, letter in enumerate(low):
            if letter in _VOWEL_FOR and i:
                found.add(low[:i] + _VOWEL_FOR[letter] + low[i + 1:])
    found = {w for w in found if w and w != low and len(w) >= 2}
    out = sorted(_keep_case(word, w) for w in found)
    rng.shuffle(out)
    return out


def question(language: str, level: int, rng: random.Random,
             avoid: set[str] | None = None) -> dict[str, object] | None:
    """One spelling question: `{"kind": "spell", "options": [...], "answer": i}`."""
    words = WORDS.get(language, {}).get(max(1, min(4, level)))
    if not words:
        return None
    fresh = [w for w in words if w not in (avoid or set())] or list(words)
    word = rng.choice(fresh)
    wrong = misspellings(word, language, rng)[:3]
    options = [word, *wrong]
    rng.shuffle(options)
    return {"kind": "spell", "word": word, "options": options, "answer": options.index(word)}
