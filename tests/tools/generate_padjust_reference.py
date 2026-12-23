# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for PADJUST, from statsmodels' multipletests and local_fdr_correction.

Writes tests/engine/fixtures/padjust-reference.json, which tests/engine/test_padjust.ts compares the
engine against at a relative error of 1e-12. Each case is a generated block of p-values (a column, a
row or several of each; uniform, tiny, tied, 0 and 1; some cells blank) and
`multipletests(p, method=...)[1]` for "holm", "bonferroni" or "fdr_bh", written back where the
p-values were. A second run of cases, from its own seed so the first stays as it was, covers the other
methods: "sidak", "holm-sidak", "simes-hochberg", "hommel", "fdr_by" and "fdr_tsbh", the last at
statsmodels' default alpha and at alphas written as PADJUST's third argument. statsmodels does not take a missing value (its answer with NaN is wrong), so a blank
cell is left out before the call and stays blank, as R's p.adjust leaves out NA. A third run, from its
own seed, covers "lfdr" (`local_fdr_correction(p, null_proportion).lfdr`) with the share of true nulls
left out or written. statsmodels refuses a p-value of 0, so the call gets the smallest positive double
in its place: the limit PADJUST answers, exact here since every other generated p-value is far above it.

Regenerate with:  uv run tests/tools/generate_padjust_reference.py
"""

import json
import random
import string
from pathlib import Path

from statsmodels.stats.multitest import local_fdr_correction, multipletests

SEED = 1232
CASES = 90
MORE_SEED = 1606
MORE_CASES = 120
LFDR_SEED = 4021
LFDR_CASES = 90
LFDR_NAMES = ["lfdr", "LFDR", "local_fdr"]
# The share of true nulls: None is left out (statsmodels' 1.0).
NULL_SHARES = [None, None, 1, 0.9, 0.5, 0.2]
SMALLEST_POSITIVE = 5e-324
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "padjust-reference.json"
# The name written in the formula (None: left out, Holm) and statsmodels' method.
METHODS = [(None, "holm"), ("holm", "holm"), ("Bonferroni", "bonferroni"), ("bonferroni", "bonferroni"), ("BH", "fdr_bh"), ("fdr_bh", "fdr_bh")]
MORE_METHODS = [
    ("sidak", "sidak"),
    ("Holm-Sidak", "holm-sidak"),
    ("simes-hochberg", "simes-hochberg"),
    ("hochberg", "simes-hochberg"),
    ("hommel", "hommel"),
    ("fdr_by", "fdr_by"),
    ("BY", "fdr_by"),
    ("fdr_tsbh", "fdr_tsbh"),
]
# The two-stage method's adjusted values depend on alpha: None is left out (statsmodels' 0.05).
ALPHAS = [None, None, 0.01, 0.1, 0.25, 0.5]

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


def adjusted(grid, method, alpha=None):
    given = [cell for row in grid for cell in row if cell != ""]
    if not given:
        return "#CALC!"
    answers = iter(multipletests(given, method=method, alpha=0.05 if alpha is None else alpha)[1].tolist())
    return [["" if cell == "" else next(answers) for cell in row] for row in grid]


def case():
    grid = block()
    written, method = rng.choice(METHODS)
    corner = f"{string.ascii_uppercase[len(grid[0]) - 1]}{len(grid)}"
    method_arg = "" if written is None else f', "{written}"'
    return {"formula": f"=PADJUST(A1:{corner}{method_arg})", "rows": grid, "expected": adjusted(grid, method)}


def more_case():
    grid = block()
    written, method = rng.choice(MORE_METHODS)
    alpha = rng.choice(ALPHAS) if method == "fdr_tsbh" else None
    corner = f"{string.ascii_uppercase[len(grid[0]) - 1]}{len(grid)}"
    alpha_arg = "" if alpha is None else f", {alpha}"
    return {"formula": f'=PADJUST(A1:{corner}, "{written}"{alpha_arg})', "rows": grid, "expected": adjusted(grid, method, alpha)}


def local_fdr(grid, null_share):
    given = [cell for row in grid for cell in row if cell != ""]
    if not given:
        return "#CALC!"
    limit = [SMALLEST_POSITIVE if p == 0 else p for p in given]
    answers = iter(local_fdr_correction(limit, null_proportion=1.0 if null_share is None else null_share).lfdr.tolist())
    return [["" if cell == "" else next(answers) for cell in row] for row in grid]


def lfdr_case():
    grid = block()
    written = rng.choice(LFDR_NAMES)
    null_share = rng.choice(NULL_SHARES)
    corner = f"{string.ascii_uppercase[len(grid[0]) - 1]}{len(grid)}"
    share_arg = "" if null_share is None else f", {null_share}"
    return {"formula": f'=PADJUST(A1:{corner}, "{written}"{share_arg})', "rows": grid, "expected": local_fdr(grid, null_share)}


def main():
    cases = [case() for _ in range(CASES)]
    rng.seed(MORE_SEED)
    cases += [more_case() for _ in range(MORE_CASES)]
    rng.seed(LFDR_SEED)
    cases += [lfdr_case() for _ in range(LFDR_CASES)]
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    OUT.write_text(f'{{"statsmodels": "0.15.0", "seed": {SEED}, "more_seed": {MORE_SEED}, "lfdr_seed": {LFDR_SEED}, "cases": [\n{lines}\n]}}\n')


main()
