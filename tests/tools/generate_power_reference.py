# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for POWER.TTEST and POWER.PROPORTIONS, from statsmodels' power classes.

Writes tests/engine/fixtures/power-reference.json, which tests/engine/test_powerAnalysis.ts compares
the engine against. Each case is a formula with one of effect size, n per group and power left out
and statsmodels' `solve_power` for it: TTestIndPower for POWER.TTEST (with ratio and alternative),
NormalIndPower of `proportion_effectsize(p1, p2)` for POWER.PROPORTIONS. A solved power is exact; a
solved n or effect size is statsmodels' root to its solver's tolerance (`brentq_expanding`, an
absolute xtol of 1e-5), so the case says which (`"solved"`). A case statsmodels answers nan for (its
root finder failed, or scipy's noncentral t answered nan) is left out, and so is a solved one whose
answer does not give back the power asked for (its solver can stop at a wrong root for "smaller").

Regenerate with:  uv run tests/tools/generate_power_reference.py
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np

from statsmodels.stats.power import NormalIndPower, TTestIndPower
from statsmodels.stats.proportion import proportion_effectsize

SEED = 1403
CASES = 160
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "power-reference.json"
ALTERNATIVES = [None, "two-sided", "larger", "smaller"]

rng = random.Random(SEED)
warnings.simplefilter("ignore")


def written(value):
    return "" if value is None else repr(value)


POWER_CHECK = 1e-6


def solved(solve):
    """statsmodels' answer, or nan where it raises (no root in its bracket)."""
    try:
        return float(np.asarray(solve()).ravel()[0])
    except ValueError:
        return math.nan


def checked(answer, power_at, power):
    """A solved answer, or nan when its power is not the one asked for."""
    if power is None or not math.isfinite(answer):
        return answer
    return answer if abs(power_at(answer) - power) <= POWER_CHECK else math.nan


def ttest_case():
    unknown = rng.choice(["power", "nobs1", "effect_size"])
    alternative = rng.choice(ALTERNATIVES)
    sign = -1 if alternative == "smaller" else 1
    known = {
        "effect_size": sign * round(rng.choice([rng.uniform(0.05, 1.5), rng.uniform(0.01, 0.1)]), 4),
        "nobs1": round(rng.choice([rng.uniform(2.5, 40), rng.uniform(40, 2000)]), 2),
        "power": round(rng.uniform(0.1, 0.99), 4),
    }
    alpha = rng.choice([None, 0.05, 0.01, 0.1])
    ratio = rng.choice([None, None, 0.5, 2, 3])
    arguments = {**known, unknown: None}
    design = {"alpha": alpha or 0.05, "ratio": ratio or 1, "alternative": alternative or "two-sided"}
    answer = solved(lambda: TTestIndPower().solve_power(**design, **arguments))
    known_power = {k: v for k, v in arguments.items() if k != "power"}
    answer = checked(answer, lambda x: TTestIndPower().power(**{**known_power, unknown: x}, **design), arguments["power"])
    args = [arguments["effect_size"], arguments["nobs1"], alpha, arguments["power"], ratio, alternative]
    while args and args[-1] is None:
        args.pop()
    text = ", ".join(f'"{a}"' if isinstance(a, str) else written(a) for a in args)
    return {"formula": f"=POWER.TTEST({text})", "expected": answer, "solved": unknown != "power"}


def proportions_case():
    unknown = rng.choice(["power", "nobs1"])
    p1 = round(rng.uniform(0.01, 0.99), 3)
    p2 = round(min(0.999, max(0.001, p1 + rng.choice([-1, 1]) * rng.uniform(0.01, 0.3))), 3)
    alpha = rng.choice([None, 0.05, 0.01])
    known = {"nobs1": round(rng.uniform(5, 3000), 1), "power": round(rng.uniform(0.1, 0.99), 4)}
    arguments = {**known, unknown: None}
    effect = proportion_effectsize(p1, p2)
    answer = solved(lambda: NormalIndPower().solve_power(effect, alpha=alpha or 0.05, **arguments))
    answer = checked(answer, lambda x: NormalIndPower().power(effect, x, alpha or 0.05), arguments["power"])
    args = [p1, p2, arguments["nobs1"], alpha, arguments["power"]]
    while args and args[-1] is None:
        args.pop()
    text = ", ".join(written(a) for a in args)
    return {"formula": f"=POWER.PROPORTIONS({text})", "expected": answer, "solved": unknown != "power"}


def main():
    makers = [ttest_case, proportions_case]
    cases = [case for case in (rng.choice(makers)() for _ in range(CASES)) if math.isfinite(case["expected"])]
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    OUT.write_text(f'{{"statsmodels": "0.15.0", "scipy": "1.18.1", "seed": {SEED}, "cases": [\n{lines}\n]}}\n')


main()
