# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["numpy==2.5.5", "duckdb==2.0.1"]
# ///
"""Reference answers for LTTB: DuckDB's lttb aggregate over series drawn from a fixed seed, some with repeated x
values, for counts drawn from 2 to two past the series' length; and fixed series for n = 2, n past the length, areas or
averages that overflow, areas that tie only once halved, and a rounded last edge.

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
# (x, y, n): the two ends only, every point, a NaN area or next-bucket average that must not win, a bucket of NaN areas,
# an infinite area beating a finite one, areas that tie only once halved, and a last bucket whose rounded edge
# brings the point before the end into its lookahead.
FIXED = [
    ([0, 1, 2, 3], [1, 3, 2, 5], 2),
    ([0, 1, 2, 3], [1, 3, 2, 5], 6),
    ([-1e308, 0, 1, 1e308], [0, 0, 1, 0], 3),
    ([0, 0, 0.2, 0.3, 0.4, 0.5], [0, 1, 0, 1e308, 1e308, 0], 4),
    ([0, 2e-161, 5e-161, 1e-160], [0, 0, 5e-164, 0], 3),
    ([-1e308, 0, 1, 1e308], [0, 0, 0, 0], 3),
    ([0, 1, 2, 3], [0, 1, 1e308, 0], 3),
    (list(range(32)), [0] * 28 + [1, 0, 100, 0], 13),
]
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "lttb-reference.json"


def case(rng, connection):
    length = int(rng.integers(3, 300))
    steps = rng.choice([0.0, 0.5, 1.0, 2.0], size=length, p=[0.1, 0.3, 0.4, 0.2])
    x = np.round(np.cumsum(steps), 1)
    # Adding 0 turns a rounded -0.0 into 0, which a formula's -0 reads as.
    y = np.round(np.cumsum(rng.normal(0, 1, length)) * 10, int(rng.integers(0, 3))) + 0.0
    return kept_points(connection, x.tolist(), y.tolist(), int(rng.integers(2, length + 3)))


def kept_points(connection, x, y, count):
    connection.execute("create or replace table points (x double, y double, i integer)")
    connection.executemany("insert into points values (?, ?, ?)", list(zip(x, y, range(len(x)))))
    kept = connection.sql(f"select lttb(x, y, {count} order by x, i) from points").fetchall()[0][0]
    return {"x": x, "y": y, "n": count, "points": [[point["x"], point["y"]] for point in kept]}


def main():
    rng = np.random.default_rng(SEED)
    connection = duckdb.connect()
    cases = [case(rng, connection) for _ in range(CASES)]
    cases += [kept_points(connection, [float(v) for v in x], [float(v) for v in y], n) for x, y, n in FIXED]
    OUT.write_text(json.dumps({"cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
