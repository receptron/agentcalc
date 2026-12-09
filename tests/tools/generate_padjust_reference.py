# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "statsmodels==0.15.0"]
# ///
"""Reference answers for PADJUST, from statsmodels' multipletests.

Writes tests/engine/fixtures/padjust-reference.json, which tests/engine/test_padjust.ts compares the
engine against at a relative error of 1e-12. Each case is a generated block of p-values (a column, a
row or several of each; uniform, tiny, tied, 0 and 1; some cells blank) and
`multipletests(p, method=...)[1]` for "holm", "bonferroni" or "fdr_bh", written back where the
p-values were. statsmodels does not take a missing value (its answer with NaN is wrong), so a blank
cell is left out before the call and stays blank, as R's p.adjust leaves out NA.

Regenerate with:  uv run tests/tools/generate_padjust_reference.py
"""

import json
import random
import string
from pathlib import Path

from statsmodels.stats.multitest import multipletests

SEED = 1232
CASES = 90
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "padjust-reference.json"
# The name written in the formula (None: left out, Holm) and statsmodels' method.
METHODS = [(None, "holm"), ("holm", "holm"), ("Bonferroni", "bonferroni"), ("bonferroni", "bonferroni"), ("BH", "fdr_bh"), ("fdr_bh", "fdr_bh")]

rng = random.Random(SEED)


def p_value(earlier):
    kind = rng.random()
    if kind < 0.15 and earlier:
        return rng.choice(earlier)
    if kind < 0.2:
        return rng.choice([0.0, 1.0])
    if kind < 0.45:
        return 10 ** -rng.uniform(0, 10)
    return rng.random()


def block():
    shape = rng.choice(["column", "row", "block"])
    rows = rng.randint(1, 25) if shape == "column" else 1 if shape == "row" else rng.randint(2, 6)
    columns = 1 if shape == "column" else rng.randint(2, 20) if shape == "row" else rng.randint(2, 5)
    blank_share = rng.choice([0, 0, 0.15])
    earlier = []
    grid = []
    for _ in range(rows):
        row = []
        for _ in range(columns):
            if rng.random() < blank_share:
                row.append("")
                continue
            value = p_value(earlier)
            earlier.append(value)
            row.append(value)
        grid.append(row)
    return grid


def adjusted(grid, method):
    given = [cell for row in grid for cell in row if cell != ""]
    if not given:
        return "#CALC!"
    answers = iter(multipletests(given, method=method)[1].tolist())
    return [["" if cell == "" else next(answers) for cell in row] for row in grid]


def case():
    grid = block()
    written, method = rng.choice(METHODS)
    corner = f"{string.ascii_uppercase[len(grid[0]) - 1]}{len(grid)}"
    method_arg = "" if written is None else f', "{written}"'
    return {"formula": f"=PADJUST(A1:{corner}{method_arg})", "rows": grid, "expected": adjusted(grid, method)}


def main():
    cases = [case() for _ in range(CASES)]
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    OUT.write_text(f'{{"statsmodels": "0.15.0", "seed": {SEED}, "cases": [\n{lines}\n]}}\n')


main()
