# /// script
# requires-python = ">=3.11"
# dependencies = ["pandas==3.1.2", "numpy==2.5.5"]
# ///
"""Reference answers for DUMMIES, from pandas' get_dummies.

Writes tests/engine/fixtures/dummies-reference.json, which tests/engine/test_dummies.ts compares the
engine against exactly. Each case is a generated column (lowercase words, whole numbers, decimals, or
a mix, with blank cells as missing values) and `pd.get_dummies(column, drop_first=..., dtype=int)`:
over the Series itself (headers are the levels), or over a one-column frame named by the header cell
(headers are `name_level`). A case whose answer has no columns is recorded as "#CALC!".

Text is lowercase only: pandas tells "A" from "a" where DUMMIES, as UNIQUE, does not.
Regenerate with:  uv run tests/tools/generate_dummies_reference.py
"""

import json
import random
from pathlib import Path

import pandas as pd

SEED = 1231
CASES = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "dummies-reference.json"
NO_COLUMNS = "#CALC!"
WORDS = ["north", "south", "east", "west", "central", "online", "retail"]
WHOLE = [1, 2, 3, 5, 8, 13, 40]
DECIMALS = [0.5, 1.25, 2.5, 7.75, 10.5]
NAMES = ["region", "plan", "channel", "grade"]

rng = random.Random(SEED)


def pool():
    kind = rng.choice(["words", "whole", "decimals", "mixed"])
    if kind == "words":
        return WORDS
    if kind == "whole":
        return WHOLE
    if kind == "decimals":
        return DECIMALS
    return WORDS[:3] + WHOLE[:3] + DECIMALS[:2]


def column():
    values = rng.sample(pool(), rng.randint(1, 5))
    blank_share = rng.choice([0, 0, 0.2])
    length = rng.randint(1, 12)
    return [None if rng.random() < blank_share else rng.choice(values) for _ in range(length)]


def cell(value):
    return "" if value is None else value


def answer(cells, drop_first, name):
    series = pd.Series(cells, dtype=object)
    frame = series.to_frame(name) if name is not None else series
    dummies = pd.get_dummies(frame, drop_first=drop_first, dtype=int)
    if dummies.shape[1] == 0:
        return NO_COLUMNS
    header = [label if isinstance(label, str) else label.item() if hasattr(label, "item") else label for label in dummies.columns]
    return [header, *dummies.astype(int).values.tolist()]


def case():
    cells = column()
    drop_first = rng.random() < 0.5
    name = rng.choice(NAMES) if rng.random() < 0.5 else None
    rows = ([name] if name is not None else []) + [cell(value) for value in cells]
    flag = "TRUE" if drop_first else "FALSE"
    header_flag = ", TRUE" if name is not None else ""
    formula = f"=DUMMIES(A1:A{len(rows)}, {flag}{header_flag})"
    return {"formula": formula, "rows": [[value] for value in rows], "expected": answer(cells, drop_first, name)}


def main():
    cases = [case() for _ in range(CASES)]
    cases.append({"formula": "=DUMMIES(A1:A3, TRUE)", "rows": [["east"], ["east"], [""]], "expected": answer(["east", "east", None], True, None)})
    cases.append({"formula": "=DUMMIES(A1:A2, FALSE, TRUE)", "rows": [["plan"], [""]], "expected": answer([None], False, "plan")})
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    OUT.write_text(f'{{"pandas": "{pd.__version__}", "seed": {SEED}, "cases": [\n{lines}\n]}}\n')


main()
