# /// script
# requires-python = "==3.13.*"
# dependencies = ["jaconv==0.5.0"]
# ///
"""Reference answers for UNICODE.NORMALIZE, HIRAGANA and KATAKANA, from Python's unicodedata.normalize
and jaconv 0.5.0's kata2hira and hira2kata.

Writes tests/engine/fixtures/unicode-kana-reference.json, which tests/engine/test_unicodeKana.ts compares
the engine against: generated strings with their four normalization forms, and generated kana strings
with both conversions, plus unicodedata.unidata_version. Strings use only characters assigned in that
Unicode version, so a JavaScript runtime with a newer Unicode normalizes them the same way.
Regenerate with:  uv run tests/tools/generate_unicode_kana_reference.py  (then `yarn format`).
"""

import json
import random
import unicodedata
from pathlib import Path

import jaconv

SEED = 1672
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "unicode-kana-reference.json"
FORMS = ("NFC", "NFD", "NFKC", "NFKD")
NORMALIZE_CASES = 400
KANA_CASES = 300
LONGEST = 12
LAST_CODE_POINT = 0x10FFFF

# Characters that decompose, compose or fold: Latin with marks and bare combining marks, Hangul syllables
# and jamo, half-width katakana and its marks, circled, parenthesised and squared forms, ligatures,
# full-width forms, superscripts, CJK compatibility ideographs, and kana with voiced marks.
INTERESTING = (
    "AaEeOoUuCcNnSsZzÀéñüÅÅΩÇẛİı"
    "̧̨̣̀́̂̃̈̊ͅ"
    "가각퓛힣각힣"
    "ｶﾞﾊﾟｳｦｰ｡"
    "①⑳㉑㊱⑴⒈㈱㈲㊤㌀㌃㍿㎡"
    "ﬁﬂﬀĲǄǆⅡⅫ"
    "Ａａ０９　！～"
    "²³⁰⁹₀½⅓ªº™"
    "豈刺塚⼀⿕"
    "がパヴガパヴゔ゛゜"
    "بﺏक़क़Ḋ̇ĐƷʒ"
)
KANA = (
    [chr(code) for code in range(0x3041, 0x30A0)]
    + [chr(code) for code in range(0x30A0, 0x3100)]
    + [chr(code) for code in range(0xFF66, 0xFFA0)]
    + list("abcXYZ012 漢字、。「」・ー〜")
)


def is_assigned(code: int) -> bool:
    return unicodedata.category(chr(code)) not in ("Cn", "Cs")


def random_assigned(rng: random.Random) -> str:
    while True:
        code = rng.randrange(0, 0x30000) if rng.random() < 0.9 else rng.randrange(0, LAST_CODE_POINT + 1)
        if is_assigned(code):
            return chr(code)


def normalize_text(rng: random.Random) -> str:
    length = rng.randrange(1, LONGEST + 1)
    return "".join(rng.choice(INTERESTING) if rng.random() < 0.7 else random_assigned(rng) for _ in range(length))


def kana_text(rng: random.Random) -> str:
    return "".join(rng.choice(KANA) for _ in range(rng.randrange(1, LONGEST + 1)))


def main() -> None:
    rng = random.Random(SEED)
    normalize = [
        {"text": text, **{form: unicodedata.normalize(form, text) for form in FORMS}}
        for text in (normalize_text(rng) for _ in range(NORMALIZE_CASES))
    ]
    kana = [
        {"text": text, "hiragana": jaconv.kata2hira(text), "katakana": jaconv.hira2kata(text)}
        for text in (kana_text(rng) for _ in range(KANA_CASES))
    ]
    reference = {"unidataVersion": unicodedata.unidata_version, "jaconv": "0.5.0", "normalize": normalize, "kana": kana}
    OUT.write_text(json.dumps(reference, ensure_ascii=True, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
