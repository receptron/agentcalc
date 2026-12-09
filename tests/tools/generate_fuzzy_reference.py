# /// script
# requires-python = ">=3.10"
# dependencies = ["rapidfuzz==3.14.7"]
# ///
"""Reference answers for FUZZYSCORE and FUZZYLOOKUP, from rapidfuzz itself, over texts drawn from a fixed
seed: Latin letters in both cases, spaces, Japanese (kana and kanji), a character outside the BMP (𠮷), so
the engine must count Unicode code points, not UTF-16 units, and letters whose lower case is special (İ
lower-cases to two code points, a final Σ to ς).

- FUZZYSCORE: rapidfuzz.distance.Levenshtein.normalized_similarity and JaroWinkler.similarity (prefix
  weight 0.1), on the texts as written (match_case TRUE) or both lower-cased with str.lower.
- FUZZYLOOKUP: rapidfuzz.process.extractOne(query, choices, scorer, score_cutoff=threshold), which answers
  the first best choice at or above the cutoff; its index, or None when no choice reaches it.

Writes tests/engine/fixtures/fuzzy-reference.json, which tests/engine/test_fuzzyTextReference.ts compares
the engine against (scores to 1e-12; lookups exactly).
Regenerate with:  uv run tests/tools/generate_fuzzy_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import rapidfuzz
from rapidfuzz import process
from rapidfuzz.distance import JaroWinkler, Levenshtein

SEED = 20261209
PAIRS = 300
LOOKUPS = 120
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "fuzzy-reference.json"
ALPHABETS = ["abcAB ", "jonsmithJOHNS ", "とうきょう東京都大阪𠮷野", "ab𠮷東", "ÄäİiΣσςß "]
SCORERS = {"levenshtein": Levenshtein.normalized_similarity, "jaro-winkler": JaroWinkler.similarity}


def word(rng, alphabet):
    return "".join(rng.choice(alphabet) for _ in range(rng.randint(0, 9)))


def edited(rng, text, alphabet):
    """A near copy: a few characters changed, dropped or added, so scores spread across 0 to 1."""
    letters = list(text)
    for _ in range(rng.randint(0, 3)):
        at = rng.randint(0, len(letters))
        kind = rng.choice(["swap", "drop", "add"])
        if kind == "add" or not letters:
            letters.insert(at, rng.choice(alphabet))
        elif kind == "drop":
            del letters[min(at, len(letters) - 1)]
        else:
            letters[min(at, len(letters) - 1)] = rng.choice(alphabet)
    return "".join(letters)


def compared(text, match_case):
    return text if match_case else text.lower()


def pair_case(rng):
    alphabet = rng.choice(ALPHABETS)
    first = word(rng, alphabet)
    second = edited(rng, first, alphabet) if rng.random() < 0.7 else word(rng, alphabet)
    method, match_case = rng.choice(list(SCORERS)), rng.random() < 0.5
    score = SCORERS[method](compared(first, match_case), compared(second, match_case))
    return {"kind": "pair", "a": first, "b": second, "method": method, "matchCase": match_case, "score": score}


def lookup_case(rng):
    alphabet = rng.choice(ALPHABETS)
    choices = [word(rng, alphabet) for _ in range(rng.randint(1, 8))]
    choices = [choice for choice in choices if choice != ""] or ["x"]
    query = edited(rng, rng.choice(choices), alphabet) if rng.random() < 0.8 else word(rng, alphabet)
    method, match_case = rng.choice(list(SCORERS)), rng.random() < 0.5
    threshold = rng.choice([0, 0.5, 0.6, 0.75, 0.8, 0.9, 1])
    best = process.extractOne(compared(query, match_case), [compared(choice, match_case) for choice in choices],
                              scorer=SCORERS[method], score_cutoff=threshold)
    return {"kind": "lookup", "query": query, "choices": choices, "method": method, "matchCase": match_case, "threshold": threshold,
            "index": None if best is None else best[2]}


def main():
    rng = random.Random(SEED)
    cases = [pair_case(rng) for _ in range(PAIRS)] + [lookup_case(rng) for _ in range(LOOKUPS)]
    OUT.write_text(json.dumps({"seed": SEED, "rapidfuzz": rapidfuzz.__version__, "cases": cases}, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
