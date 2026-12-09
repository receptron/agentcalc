# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for MERGEASOF, from pandas itself: pd.merge_asof(left, right, on, by, direction,
suffixes) over pairs of tables drawn from a fixed seed.

The on column holds whole numbers in order, repeated on both sides, so exact matches, ties and rows with
no match on one side come up; a few cases break the order, write a blank or text on it, which pandas
refuses (#VALUE!). The by columns are object dtype: letters, a number and the same number written as
text ("1" beside 1, which pandas never matches), and blanks. Clashing headers take the suffixes.

Writes tests/engine/fixtures/table-merge-asof-reference.json, which
tests/engine/test_tableMergeAsofReference.ts compares the engine against exactly.
Regenerate with:  uv run tests/tools/generate_table_merge_asof_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import pandas as pd

SEED = 20261209
CASES = 160
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "table-merge-asof-reference.json"
BY_POOL = ["a", "b", 1, "1", None]
LEFT_NAMES = ["g", "h", "x", "v"]
RIGHT_NAMES = ["g", "h", "y", "v"]
DIRECTIONS = ["backward", "forward", "nearest"]
SUFFIXES = [("_l", "_r"), ("", "_r"), ("", "")]
TALLEST = 7
SPREAD = 20


def on_values(rng, height):
    values = sorted(rng.randint(0, SPREAD) for _ in range(height))
    broken = rng.random()
    if height > 1 and broken < 0.04:
        rng.shuffle(values)
    elif height > 0 and broken < 0.06:
        values[rng.randrange(height)] = None
    elif height > 0 and broken < 0.08:
        values[rng.randrange(height)] = "c"
    return values


def side(rng, names, by_count):
    """A table: "t" (the on column) somewhere among its by columns and others, and its rows."""
    others = rng.sample(names[by_count:], rng.randint(0, len(names) - by_count))
    header = ["t", *names[:by_count], *others]
    rng.shuffle(header)
    height = rng.randint(0, TALLEST)
    start = rng.randint(0, 50) * 100
    times = on_values(rng, height)
    rows = []
    for r in range(height):
        row = []
        for c, name in enumerate(header):
            if name == "t":
                row.append(times[r])
            elif name in names[:by_count]:
                row.append(rng.choice(BY_POOL))
            else:
                row.append(start + r * 10 + c)
        rows.append(row)
    return header, rows


def frame(header, rows):
    data = pd.DataFrame(rows, columns=header, dtype=object)
    numbers = all(isinstance(v, int) for v in data["t"])
    data["t"] = data["t"].astype("int64") if numbers else data["t"]
    return data


def answer(left, right, by, direction, suffixes):
    try:
        merged = pd.merge_asof(left, right, on="t", by=by, direction=direction, suffixes=suffixes)
    except Exception:  # pandas refuses: the engine answers #VALUE!
        return "#VALUE!"
    body = merged.astype(object).where(merged.notna(), None).values.tolist()
    return [list(merged.columns), *body]


def written(rng, header, name):
    return str(header.index(name) + 1) if rng.random() < 0.3 else f'"{name}"'


def args(*parts):
    kept = [part or "" for part in parts]
    while kept and kept[-1] == "":
        kept.pop()
    return ",".join(kept)


def case(rng):
    by_count = rng.choice([0, 0, 1, 1, 2])
    lh, lrows = side(rng, LEFT_NAMES, by_count)
    rh, rrows = side(rng, RIGHT_NAMES, by_count)
    by = LEFT_NAMES[:by_count]
    direction = rng.choice([None, *DIRECTIONS])
    suffixes = rng.choice([None, *SUFFIXES])
    expected = answer(frame(lh, lrows), frame(rh, rrows), by or None, direction or "backward", suffixes or ("_x", "_y"))
    on = '"t"'
    by_written = None if not by else (f'"{by[0]}"' if len(by) == 1 else "{" + ",".join(f'"{b}"' for b in by) + "}")
    written_suffixes = suffixes and "{" + ",".join(f'"{s}"' for s in suffixes) + "}"
    rest = args(by_written, direction and f'"{direction.upper() if rng.random() < 0.2 else direction}"', written_suffixes)
    return {"left": [lh, *lrows], "right": [rh, *rrows], "on": on, "rest": rest, "expected": expected}


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
