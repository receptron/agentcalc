# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Reference answers for SAMPLE, from pandas itself: DataFrame.sample(n=, frac=, replace=,
random_state=) over generated tables, seeds and sizes, the rows in the order pandas gives them.

Each table's rows are told apart by their first cell (the row's number), so the expected rows name
exactly which rows pandas drew. Seeds are 0, 1, 2^32 - 1 and random ones up to 2^32 - 1, sometimes
written with a fraction (SAMPLE truncates it, as BOOTSTRAP.CI does; pandas would refuse it). Sizes are
whole numbers (pandas' n) from 0 to past the row count, and fractions (pandas' frac), including ones
whose frac * rows is a tie that pandas' round() takes to the even number, and fractions above 1 with
replacement. Tables run from no rows to a few hundred, with and without a header row. A sample pandas
refuses (negative, larger than the table without replacement, rows from an empty table) expects #NUM!.

Writes tests/engine/fixtures/sample-reference.json, which tests/engine/test_sampleReference.ts compares
the engine against exactly.
Regenerate with:  uv run tests/tools/generate_sample_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import pandas as pd

SEED = 20261211
CASES = 160
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "sample-reference.json"
MAX_SEED = 2**32 - 1
HEIGHTS = [0, 1, 2, 3, 5, 8, 10, 20, 37, 64, 150, 400]


def table(rng):
    """A table: its header and rows, each row starting with its own number."""
    width = rng.randint(1, 3)
    header = ["id", "x", "y"][:width]
    rows = [[r, *(f"{chr(97 + r % 26)}{c}" for c in range(1, width))] for r in range(rng.choice(HEIGHTS))]
    return header, rows


def seed_choice(rng):
    """The seed pandas uses, and how the formula writes it."""
    seed = rng.choice([0, 1, 42, MAX_SEED, rng.randint(0, MAX_SEED), rng.randint(0, 1000)])
    return seed, (f"{seed}.75" if rng.random() < 0.1 else str(seed))


def size_choice(rng, height, replace):
    """n or frac: pandas' keyword and value."""
    pick = rng.random()
    if pick < 0.5:
        return "n", rng.randint(-1 if rng.random() < 0.05 else 0, height + 2)
    if pick < 0.65 and height > 0:
        return "frac", (2 * rng.randint(0, height) + 1) / (2 * height)  # frac * rows is a tie
    if pick < 0.75:
        return "frac", rng.choice([-0.5, -1]) if rng.random() < 0.3 else rng.uniform(1.01, 3)
    return "frac", rng.choice([0.1, 0.25, 0.5, 0.3333, 0.9, rng.random()])


def expected(header, rows, size, replace, seed, has_header):
    frame = pd.DataFrame(rows, columns=header, dtype=object)
    try:
        drawn = frame.sample(**{size[0]: size[1]}, replace=replace, random_state=seed)
    except ValueError:  # pandas or numpy refuses: the engine answers #NUM!
        return "#NUM!"
    body = drawn.values.tolist()
    if not body and not has_header:
        return "#CALC!"
    return [header, *body] if has_header else body


def case(rng):
    header, rows = table(rng)
    replace = rng.random() < 0.35
    has_header = rng.random() < 0.5 or not rows  # a range always has a row: no rows is a header alone
    seed, written_seed = seed_choice(rng)
    size = size_choice(rng, len(rows), replace)
    answer = expected(header, rows, size, replace, seed, has_header)
    written_size = repr(float(size[1])) if size[0] == "frac" else str(size[1])
    flags = [written_seed, "TRUE" if replace else "FALSE", "TRUE" if has_header else "FALSE"]
    return {"table": [header, *rows] if has_header else rows, "args": ",".join([written_size, *flags]), "expected": answer}


def main():
    rng = random.Random(SEED)
    cases = [case(rng) for _ in range(CASES)]
    OUT.write_text(json.dumps({"seed": SEED, "pandas": pd.__version__, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
