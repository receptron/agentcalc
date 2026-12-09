# /// script
# requires-python = ">=3.10"
# dependencies = ["pandas==3.0.5", "numpy==2.5.2"]
# ///
"""Which texts pandas reads as a rolling window's duration, and how long each is: texts drawn from a fixed
seed out of numbers (fractions, signs, ones past pandas' range), units in every case, and the spaces and
other text between them. A text is a duration when Series.rolling(text) takes it over a datetime index;
its length is to_offset(text).nanos, written as a decimal string so it stays exact.

Writes tests/engine/fixtures/duration-reference.json, which tests/engine/test_pandasDuration.ts compares
pandasDurationNanoseconds against exactly.
Regenerate with:  uv run tests/tools/generate_duration_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import random
from pathlib import Path

import pandas as pd
from pandas.tseries.frequencies import to_offset

SEED = 20261209
CASES = 3000
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "duration-reference.json"
NUMBERS = ["", "1", "2", "0", "1.5", ".5", "10", "01", "3.", "0.1", "0.3", "2.9999999999", "1e3", "-1", "+2", "-.5",
           "106751", "106752", "9223372036854", "9223372036854.775", "9223372036854.774", "9223372036854775",
           "9223372036854775807", "1.0000001", "0.0001", "12345.6789", "7", "-0", "+", "-", "."]
UNITS = ["D", "d", "h", "s", "ms", "us", "ns", "min", "MIN", "Min", "mIn", "H", "S", "T", "W", "M", "US", "NS", "Us",
         "nS", "MS", "Ms", "D-MON", "h-1", "x", ""]
BETWEEN = ["", " ", "  ", "\t", "+", "-", "_", ",", "1"]
SERIES = pd.Series([1.0], index=pd.to_datetime(["2023-03-15"]))


def drawn_text(rng: random.Random) -> str:
    parts = []
    for _ in range(rng.choice([1, 1, 1, 2, 2, 3, 4])):
        before = rng.choice(BETWEEN) if rng.random() < 0.12 else ""
        space = " " if rng.random() < 0.05 else ""
        parts.append(before + rng.choice(NUMBERS) + space + rng.choice(UNITS))
    lead = "" if rng.random() < 0.95 else rng.choice([" ", "+", " +"])
    trail = "" if rng.random() < 0.95 else " "
    return lead + "".join(parts) + trail


def pandas_nanoseconds(text: str) -> str | None:
    try:
        SERIES.rolling(text)
        return str(to_offset(text).nanos)
    except Exception:  # pandas raises a range of errors for a text it does not read
        return None


def main() -> None:
    rng = random.Random(SEED)
    texts = [drawn_text(rng) for _ in range(CASES)]
    cases = [{"text": text, "nanoseconds": pandas_nanoseconds(text)} for text in texts]
    OUT.write_text(json.dumps({"pandas": pd.__version__, "seed": SEED, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
