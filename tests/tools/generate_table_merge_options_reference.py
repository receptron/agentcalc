# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for MERGE's cross join, indicator and validate, from pandas itself:
pd.merge(left, right, how="cross") and pd.merge(..., indicator=, validate=) over pairs of tables drawn
from a fixed seed.

Keys are drawn from a pool that is sometimes small (keys repeat on one side, both or neither) and
sometimes large (keys unique), with blanks (None) and the number 1 beside the text "1". The indicator is
True, False, blank, a fresh name, a name either table has (pandas refuses it) or a name a suffix made.
For that last one pandas silently overwrites the suffixed column; MERGE refuses it instead, so the
case expects #VALUE! and says so in "note". validate is each of pandas' eight spellings, sometimes in
capitals, or a name pandas does not know. A cross join sometimes names keys, which pandas refuses.
Every refusal expects #VALUE!.

An inner key join's rows are put in the order pandas documents (the left keys' order), as
generate_table_merge_reference.py explains, checked to be the same rows pandas' inner join gives.

Writes tests/engine/fixtures/table-merge-options-reference.json, which
tests/engine/test_tableMergeOptionsReference.ts compares the engine against exactly.
Regenerate with:  uv run tests/tools/generate_table_merge_options_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import pandas as pd

SEED = 20261210
CASES = 300
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "table-merge-options-reference.json"
SMALL_POOL = [1, 2, "a", "1", None]
LARGE_POOL = list(range(1, 40)) + ["a", "b", "c", "1"]
LEFT_NAMES = ["k", "g", "x", "v"]
RIGHT_NAMES = ["k", "g", "y", "v"]
HOWS = [None, "inner", "left", "right", "outer"]
SUFFIXES = [None, None, ("_l", "_r"), ("", "_r")]
VALIDATIONS = ["one_to_one", "1:1", "one_to_many", "1:m", "many_to_one", "m:1", "many_to_many", "m:m"]
SIDE_COLUMN = "__side"


def side(rng, names, key_count, tallest):
    """A table: a random choice of its names (keys first in the pool's order) and its rows."""
    header = names[:key_count] + rng.sample(names[key_count:], rng.randint(0, len(names) - key_count))
    rng.shuffle(header)
    pool = rng.choice([SMALL_POOL, LARGE_POOL])
    start = rng.randint(0, 50) * 100
    rows = [[rng.choice(pool) if name in names[:key_count] else start + r * 10 + c for c, name in enumerate(header)] for r in range(rng.randint(0, tallest))]
    return header, rows


def rows_of(frame):
    return frame.astype(object).where(frame.notna(), None).values.tolist()


def indicator_choice(rng, left_header, right_header):
    """The indicator: pandas' value, and how the formula writes it (None when left out)."""
    choice = rng.choice(["none", "true", "true", "false", "blank", "name", "name", "left", "right", "suffixed"])
    if choice == "none":
        return False, None
    if choice in ("true", "false"):
        return choice == "true", choice.upper()
    name = {"blank": "", "name": "src", "left": rng.choice(left_header), "right": rng.choice(right_header), "suffixed": rng.choice(["v_x", "v_l", "g_y"])}[choice]
    return name, f'"{name}"'


def in_left_order(left, right, keys, suffixes, merged, indicator_name):
    """pandas' inner join in its documented order: its left join's matched rows, checked to be the same rows."""
    joined = pd.merge(left, right, how="left", suffixes=suffixes, indicator=SIDE_COLUMN, **keys)
    matched = joined[joined[SIDE_COLUMN] == "both"].drop(columns=SIDE_COLUMN)
    if indicator_name:
        matched[indicator_name] = "both"
    assert sorted(map(repr, rows_of(matched))) == sorted(map(repr, rows_of(merged)))
    return matched


def answer(left, right, how, keys, suffixes, indicator, validate):
    """pandas' answer: its header and rows, or #VALUE! where it raises; and a note where MERGE differs."""
    try:
        merged = pd.merge(left, right, how=how, suffixes=suffixes, indicator=indicator, validate=validate, **keys)
        plain = pd.merge(left, right, how=how, suffixes=suffixes, validate=validate, **keys)
    except Exception:  # pandas refuses: the engine answers #VALUE!
        return "#VALUE!", None
    name = "_merge" if indicator is True else indicator
    if name and name in plain.columns:
        return "#VALUE!", f"pandas overwrites the column {name} with the indicator; MERGE refuses"
    if how == "inner":
        merged = in_left_order(left, right, keys, suffixes, merged, name)
    return [list(merged.columns), *rows_of(merged)], None


def written_args(*parts):
    written = [part or "" for part in parts]
    while written and written[-1] == "":
        written.pop()
    return ",".join(written)


def keys_of(rng, key_count, crossing):
    """pandas' key arguments and how the formula writes left_key (right_key is left out: the same names)."""
    if crossing and rng.random() < 0.9:
        return {}, None
    left_on = LEFT_NAMES[:key_count]
    written = '"k"' if key_count == 1 else "{" + ",".join(f'"{name}"' for name in left_on) + "}"
    return {"left_on": left_on, "right_on": RIGHT_NAMES[:key_count]}, written


def case(rng):
    crossing = rng.random() < 0.35
    key_count = rng.choice([1, 1, 2])
    lh, lrows = side(rng, LEFT_NAMES, key_count, 4 if crossing else 7)
    rh, rrows = side(rng, RIGHT_NAMES, key_count, 4 if crossing else 7)
    how = "cross" if crossing else rng.choice(HOWS)
    suffixes = rng.choice(SUFFIXES)
    indicator, written_indicator = indicator_choice(rng, lh, rh)
    validate = rng.choice([None, None, None, None, *VALIDATIONS, "one_to_two"])
    keys, written_left_key = keys_of(rng, key_count, crossing)
    left = pd.DataFrame(lrows, columns=lh, dtype=object)
    right = pd.DataFrame(rrows, columns=rh, dtype=object)
    expected, note = answer(left, right, how or "inner", keys, suffixes or ("_x", "_y"), indicator, validate)
    written_how = how and f'"{how.upper() if rng.random() < 0.2 else how}"'
    written_suffixes = suffixes and "{" + ",".join(f'"{s}"' for s in suffixes) + "}"
    written_validate = validate and f'"{validate.upper() if rng.random() < 0.2 else validate}"'
    args = written_args(written_left_key, None, written_how, written_suffixes, written_indicator, written_validate)
    each = {"left": [lh, *lrows], "right": [rh, *rrows], "args": args, "expected": expected}
    return {**each, "note": note} if note else each


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
