"""What the server says about the air itself: the alert's words (#350), in the
house's language. The screens' lines are the frontend's (screens.json `air.*`).

German is machine-drafted, informal "du", like the rest of the German
catalogs (docs/TRANSLATING.md). A language without an entry says English.
"""

from __future__ import annotations

WORDS: dict[str, dict[str, str]] = {
    "en": {
        "outdoor_title": "The air outside is unhealthy",
        "outdoor_message": "Air quality index {aqi}. Close the windows and keep them shut for now.",
        "indoor_title": "{room}: the air is poor",
        "indoor_title_house": "The air inside is poor",
        "indoor_open": "Air quality index {aqi}. Open a window or turn on a fan to clear it.",
        "indoor_shut": (
            "Air quality index {aqi}. The air outside is bad too: keep the "
            "windows shut and run an air purifier if you have one."
        ),
    },
    "de": {
        "outdoor_title": "Die Luft draußen ist ungesund",
        "outdoor_message": (
            "Luftqualitätsindex {aqi}. Mach die Fenster zu und lass sie erst "
            "mal geschlossen."
        ),
        "indoor_title": "{room}: Die Luft ist schlecht",
        "indoor_title_house": "Die Luft drinnen ist schlecht",
        "indoor_open": (
            "Luftqualitätsindex {aqi}. Mach ein Fenster auf oder schalte einen "
            "Ventilator ein."
        ),
        "indoor_shut": (
            "Luftqualitätsindex {aqi}. Draußen ist die Luft auch schlecht: Lass "
            "die Fenster zu und schalte einen Luftreiniger ein, wenn du einen "
            "hast."
        ),
    },
    "ar": {
        "outdoor_title": "الهواء في الخارج غير صحي",
        "outdoor_message": "مؤشر جودة الهواء {aqi}. أغلق النوافذ وأبقها مغلقة الآن.",
        "indoor_title": "{room}: الهواء سيئ",
        "indoor_title_house": "الهواء في الداخل سيئ",
        "indoor_open": "مؤشر جودة الهواء {aqi}. افتح نافذة أو شغّل مروحة لتنقيته.",
        "indoor_shut": (
            "مؤشر جودة الهواء {aqi}. الهواء في الخارج سيئ أيضًا: أبقِ النوافذ "
            "مغلقة وشغّل منقّي الهواء إن كان لديك واحد."
        ),
    },
}


def word(tag: str | None, key: str, **values: object) -> str:
    """One of the alert's words in the tag's language ("de-DE" → German)."""
    lang = (tag or "en").replace("_", "-").split("-")[0].lower()
    table = WORDS.get(lang, WORDS["en"])
    text = table.get(key) or WORDS["en"][key]
    return text.format(**values) if values else text
