# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["numpy==2.5.5", "duckdb==2.0.1"]
# ///
"""Reference answers for LTTB: DuckDB's lttb aggregate over series drawn from a fixed seed, some with repeated x
values, for counts from 2 to past the series' length.

Writes tests/engine/fixtures/lttb-reference.json, which tests/engine/test_lttbReference.ts compares the engine
against.
Regenerate with:  uv run tests/tools/generate_lttb_reference.py && yarn format
"""

import json
from pathlib import Path

import duckdb
import numpy as np

SEED = 402
CASES = 40
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "lttb-reference.json"


def case(rng, connection):
    length = int(rng.integers(3, 300))
    steps = rng.choice([0.0, 0.5, 1.0, 2.0], size=length, p=[0.1, 0.3, 0.4, 0.2])
    x = np.round(np.cumsum(steps), 1)
    # Adding 0 turns a rounded -0.0 into 0, which a formula's -0 reads as.
    y = np.round(np.cumsum(rng.normal(0, 1, length)) * 10, int(rng.integers(0, 3))) + 0.0
    count = int(rng.integers(2, length + 3))
    rows = list(zip(x.tolist(), y.tolist(), range(length)))
    connection.execute("create or replace table points (x double, y double, i integer)")
    connection.executemany("insert into points values (?, ?, ?)", rows)
    kept = connection.sql(f"select lttb(x, y, {count} order by x, i) from points").fetchall()[0][0]
    return {"x": x.tolist(), "y": y.tolist(), "n": count, "points": [[point["x"], point["y"]] for point in kept]}


def main():
    rng = np.random.default_rng(SEED)
    connection = duckdb.connect()
    OUT.write_text(json.dumps({"cases": [case(rng, connection) for _ in range(CASES)]}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
