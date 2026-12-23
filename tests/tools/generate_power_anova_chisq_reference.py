# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for POWER.ANOVA and POWER.CHISQ, from statsmodels' power classes.

Writes tests/engine/fixtures/power-anova-chisq-reference.json, which
tests/engine/test_powerAnovaChisq.ts compares the engine against. Each case is a formula with one of
effect size, n and power left out and statsmodels' `solve_power` for it: FTestAnovaPower (Cohen's f,
total n, k_groups) for POWER.ANOVA, GofChisquarePower (Cohen's w, n, n_bins) for POWER.CHISQ. A
solved power is exact; a solved n or effect size is statsmodels' root to its solver's tolerance, so
the case says which (`"solved"`). A case statsmodels cannot answer (its root finder raised or answered
nan) is left out, and so is a solved one whose answer does not give back the power asked for.
FTestAnovaPower solves an effect size only inside (1e-8, 1 - 1e-8), so the effect sizes drawn stay
below 1.

Regenerate with:  uv run tests/tools/generate_power_anova_chisq_reference.py
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np

from statsmodels.stats.power import FTestAnovaPower, GofChisquarePower

SEED = 4022
CASES = 160
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "power-anova-chisq-reference.json"
POWER_CHECK = 1e-6

rng = random.Random(SEED)
warnings.simplefilter("ignore")


def solved(solve):
    try:
        return float(np.asarray(solve()).ravel()[0])
    except (ValueError, RuntimeError):
        return math.nan


def checked(answer, power_at, power):
    if power is None or not math.isfinite(answer):
        return answer
    return answer if abs(power_at(answer) - power) <= POWER_CHECK else math.nan


def formula(name, args):
    while args and args[-1] is None:
        args.pop()
    return f"={name}({', '.join('' if a is None else repr(a) for a in args)})"


def case(name, solver, cells_key, cells_choices, smallest_per_cell):
    unknown = rng.choice(["power", "nobs", "effect_size"])
    cells = rng.choice(cells_choices)
    smallest = smallest_per_cell * cells + 1
    known = {
        "effect_size": round(rng.choice([rng.uniform(0.05, 0.9), rng.uniform(0.01, 0.1)]), 4),
        "nobs": round(rng.choice([rng.uniform(smallest, 60), rng.uniform(60, 3000)]), 1),
        "power": round(rng.uniform(0.1, 0.99), 4),
    }
    alpha = rng.choice([None, 0.05, 0.01, 0.1])
    arguments = {**known, unknown: None}
    design = {"alpha": alpha or 0.05, cells_key: cells}
    answer = solved(lambda: solver().solve_power(**arguments, **design))
    known_power = {k: v for k, v in arguments.items() if k != "power"}
    answer = checked(answer, lambda x: solver().power(**{**known_power, unknown: x}, **design), arguments["power"])
    written_cells = None if cells == 2 and rng.random() < 0.5 else cells
    args = [arguments["effect_size"], arguments["nobs"], alpha, arguments["power"], written_cells]
    return {"formula": formula(name, args), "expected": answer, "solved": unknown != "power"}


def anova_case():
    return case("POWER.ANOVA", FTestAnovaPower, "k_groups", [2, 3, 4, 5, 8], 2)


def chisq_case():
    return case("POWER.CHISQ", GofChisquarePower, "n_bins", [2, 3, 4, 6, 10], 0)


def main():
    makers = [anova_case, chisq_case]
    cases = [each for each in (rng.choice(makers)() for _ in range(CASES)) if math.isfinite(each["expected"])]
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    OUT.write_text(f'{{"statsmodels": "0.15.0", "scipy": "1.18.1", "seed": {SEED}, "cases": [\n{lines}\n]}}\n')


main()
