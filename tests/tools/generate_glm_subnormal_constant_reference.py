# /// script
# requires-python = ">=3.10"
# ///
"""Reference coefficients for GLM's constant-only binomial identity fit on a column far above 1.

Writes tests/engine/fixtures/glm-subnormal-constant-reference.json, which tests/engine/test_glmSubnormalConstant.ts
compares GLM's coefficient against. Each case is rows of successes s, one column entry e far above 1 and trials T,
repeated `copies` times, fitted with no constant and taken on the failures (every row's failures are few). The
coefficient is Σs / (ΣT·e) exactly, rounded once to a double; most lie below the normal doubles.
Regenerate with:  uv run tests/tools/generate_glm_subnormal_constant_reference.py
"""

import json
import random
from fractions import Fraction
from pathlib import Path

SEED = 692
CASES = 40
MOST_ROWS = 6
MOST_FAILURES = 64
TRIALS = 2**53
FIXTURE = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "glm-subnormal-constant-reference.json"
ENTRIES = [1e308, -1e308, 1.7976931348623157e308, 2.0**1020 * 1.25, -(2.0**1023) * 1.5, 3e307]
# #692's rows: 512 copies of [T − k, 1E308, T], k = 11 already rounded once, k = 12 twice before.
FIXED = [{"copies": 512, "rows": [[TRIALS - k, 1e308, TRIALS]]} for k in (11, 12)]


def drawn(rng: random.Random) -> dict:
    entry = rng.choice(ENTRIES)
    rows = []
    for _ in range(rng.randint(1, MOST_ROWS)):
        trials = TRIALS - rng.randint(0, 2**20)
        rows.append([trials - rng.randint(1, MOST_FAILURES), entry, trials])
    return {"copies": 1, "rows": rows}


def coefficient(case: dict) -> float:
    rows = case["rows"] * case["copies"]
    successes = sum(Fraction(row[0]) for row in rows)
    trials = sum(Fraction(row[2]) for row in rows)
    return float(successes / (trials * Fraction(rows[0][1])))


def main() -> None:
    rng = random.Random(SEED)
    cases = FIXED + [drawn(rng) for _ in range(CASES)]
    entries = [{**case, "coefficient": coefficient(case)} for case in cases]
    FIXTURE.write_text(json.dumps({"seed": SEED, "cases": entries}, indent=1) + "\n")
    print(f"{len(entries)} cases -> {FIXTURE}")


if __name__ == "__main__":
    main()
