# /// script
# requires-python = ">=3.10"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference answers for Student's t upper quantile, the t > 0 with P(T > t) = q, at a fractional ν.

At 300 bits the tail is ½·I_y(ν/2, ½), y = ν / (ν + t²), by mpmath's betainc where y < ½; elsewhere it is ½ − the mass
x^½ (1 − x)^b / (½ B(½, b)) · 2F1(b + ½, 1; 3/2; x), x = 1 − y, b = ν/2, whose terms are all positive. The root is
bisected in ln t to far past a double's digits; Python's float of an mpf rounds correctly. Draws whose root is past
ROOT_CAP are redrawn.

Writes tests/engine/fixtures/student-quantile-small-df-reference.json, which tests/engine/test_studentQuantileSmallDf.ts
compares the engine's t quantile against.
Regenerate with:  MPLBACKEND=Agg uv run --with mpmath==1.3.0 python -I tests/tools/generate_student_quantile_small_df_reference.py
"""

import json
import random
from pathlib import Path

import mpmath

SEED = 152
PRECISION_BITS = 300
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "student-quantile-small-df-reference.json"
HALF = mpmath.mpf(1) / 2
# ν spread evenly in its logarithm over the fractional range the engine polishes, and q over the tail's range.
FREEDOM_EXPONENTS = (-5, 0)
TAIL_RANGE = (0.001, 0.5)
DRAWS = 60
ROOT_CAP = 1e300
BISECTIONS = 400
# #152's examples (ν, q), and the re-measured ones in its claim comment.
EXAMPLES = [(1e-5, 0.49999), (1e-5, 0.4999), (1e-3, 0.4), (1e-3, 0.25), (1e-2, 0.4), (0.01, 0.1), (0.002, 0.2)]

mpmath.mp.prec = PRECISION_BITS
rng = random.Random(SEED)


def upper_tail(t, df):
    """P(T > t) for t > 0."""
    y = df / (df + t * t)
    b = df / 2
    if y < HALF:
        return HALF * mpmath.betainc(b, HALF, 0, y, regularized=True)
    x = 1 - y
    front = mpmath.sqrt(x) * y**b / (HALF * mpmath.beta(HALF, b))
    return HALF - HALF * front * mpmath.hyp2f1(b + HALF, 1, mpmath.mpf(3) / 2, x)


def quantile(q, df):
    """The t > 0 with P(T > t) = q, bisected in ln t, or None where it is past ROOT_CAP."""
    q = mpmath.mpf(q)
    df = mpmath.mpf(df)
    low, high = mpmath.log(mpmath.mpf(10) ** -300), mpmath.log(mpmath.mpf(ROOT_CAP))
    if upper_tail(mpmath.exp(high), df) > q:
        return None
    for _ in range(BISECTIONS):
        middle = (low + high) / 2
        if upper_tail(mpmath.exp(middle), df) > q:
            low = middle
        else:
            high = middle
    return mpmath.exp((low + high) / 2)


def row(df, q):
    root = quantile(q, df)
    return None if root is None else {"df": df, "q": q, "t": float(root)}


def drawn_rows():
    rows = []
    while len(rows) < DRAWS:
        df = 10 ** rng.uniform(*FREEDOM_EXPONENTS)
        found = row(df, rng.uniform(*TAIL_RANGE))
        if found is not None:
            rows.append(found)
    return rows


def main():
    examples = [found for found in (row(df, q) for df, q in EXAMPLES) if found is not None]
    FIXTURE.write_text(json.dumps({"examples": examples, "drawn": drawn_rows()}, indent=2) + "\n")


if __name__ == "__main__":
    main()
