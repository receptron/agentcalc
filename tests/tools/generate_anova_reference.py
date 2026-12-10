# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0", "pandas==3.0.5"]
# ///
"""Reference tables for ANOVA.TABLE and ANOVA2, and Welch's p for ANOVA.TEST, from statsmodels and scipy.

Writes tests/engine/fixtures/anova-reference.json, which tests/engine/test_anovaTables.ts compares
the engine against:
- ANOVA.TABLE: statsmodels anova_lm(ols("y ~ C(g)"), typ=1), rows Between Groups and Within Groups,
  Total = their sum, F crit = scipy.stats.f.ppf(0.95, df, df_within), eta squared = SS between / total.
- ANOVA.TABLE(..., "welch") and ANOVA.TEST(..., "welch"): scipy.stats.f_oneway(equal_var=False) for F
  and p, statsmodels anova_oneway(use_var="unequal") for the degrees of freedom (checked to agree on F).
- ANOVA2: anova_lm(ols("y ~ C(A)*C(B)"), typ=1) with replication (rows Sample, Columns, Interaction,
  Within) and "y ~ C(A)+C(B)" without (Rows, Columns, Error), the Analysis ToolPak's labels.
An F with no error variance is #DIV/0! in its cell (statsmodels answers inf or nan there).
Regenerate with:  uv run tests/tools/generate_anova_reference.py
"""

import json
import math
import random
import warnings
from fractions import Fraction
from pathlib import Path

import numpy as np
import pandas as pd
import statsmodels.formula.api as smf
from scipy import stats
from statsmodels.stats.anova import anova_lm
from statsmodels.stats.oneway import anova_oneway

SEED = 1447
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
DIV_ZERO = "#DIV/0!"
ALPHA = 0.05
SOURCE_HEADER = ["Source of Variation", "SS", "df", "MS", "F", "P-value", "F crit"]

rng = random.Random(SEED)
cases = []
tables = []


def num(value):
    return repr(float(value))


def ranges(groups):
    return ",".join(f"{LETTERS[i]}1:{LETTERS[i]}{len(g)}" for i, g in enumerate(groups))


def crit(dfn, dfd):
    return num(stats.f.ppf(1 - ALPHA, dfn, dfd))


def quiet(call):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return call()


def exact_mean(values):
    return sum(map(Fraction, values)) / len(values)


def without_noise(frame, exact_error):
    """The frame with its residual set to 0 where the exact residual is 0: least squares leaves
    rounding noise there (1e-29), which would read as an F of 1e30 instead of no error variance."""
    if exact_error != 0:
        return frame
    frame = frame.copy()
    frame.iloc[-1, frame.columns.get_loc("sum_sq")] = 0.0
    frame.iloc[-1, frame.columns.get_loc("mean_sq")] = 0.0
    return frame


def source_rows(frame, labels, error_label):
    """The ToolPak rows from an anova_lm frame whose last row is the residual."""
    error = frame.iloc[-1]
    rows = []
    for (_, row), label in zip(frame.iloc[:-1].iterrows(), labels):
        tested = [num(row["F"]), num(row["PR(>F)"])] if error["sum_sq"] > 0 else [DIV_ZERO, DIV_ZERO]
        rows.append([label, num(row["sum_sq"]), num(row["df"]), num(row["mean_sq"]), *tested, crit(row["df"], error["df"])])
    rows.append([error_label, num(error["sum_sq"]), num(error["df"]), num(error["mean_sq"]), "", "", ""])
    rows.append(["Total", num(frame["sum_sq"].sum()), num(frame["df"].sum()), "", "", "", ""])
    return rows


def one_way(groups):
    data = pd.DataFrame({"y": [v for g in groups for v in g], "g": [i for i, g in enumerate(groups) for _ in g]})
    exact = sum((Fraction(v) - exact_mean(g)) ** 2 for g in groups for v in g)
    frame = without_noise(quiet(lambda: anova_lm(smf.ols("y ~ C(g)", data).fit(), typ=1)), exact)
    rows = source_rows(frame, ["Between Groups"], "Within Groups")
    total = frame["sum_sq"].sum()
    eta = num(frame["sum_sq"].iloc[0] / total) if total > 0 else DIV_ZERO
    values = [[*SOURCE_HEADER, "eta squared"]] + [row + [eta if i == 0 else ""] for i, row in enumerate(rows)]
    tables.append({"formula": f"=ANOVA.TABLE({ranges(groups)})", "columns": groups, "values": values})
    # scipy answers 0 (an infinite F) where no group varies; ANOVA.TEST has always answered #DIV/0! there.
    classic = DIV_ZERO if exact == 0 else num(quiet(lambda: stats.f_oneway(*groups).pvalue))
    cases.append({"formula": f"=ANOVA.TEST({ranges(groups)})", "columns": groups, "value": classic})


def welch(groups):
    refs = ranges(groups)
    if any(len(g) < 2 or len(set(g)) == 1 for g in groups):
        values, p = [[DIV_ZERO]], DIV_ZERO
    else:
        result = stats.f_oneway(*groups, equal_var=False)
        check = anova_oneway(groups, use_var="unequal", welch_correction=True)
        assert math.isclose(result.statistic, check.statistic, rel_tol=1e-9)
        dfn, dfd = check.df
        p = num(result.pvalue)
        values = [["Source of Variation", "F", "df num", "df den", "P-value", "F crit"], ["Welch", num(result.statistic), num(dfn), num(dfd), p, crit(dfn, dfd)]]
    tables.append({"formula": f'=ANOVA.TABLE({refs},"welch")', "columns": groups, "values": values})
    cases.append({"formula": f'=ANOVA.TEST({refs},"welch")', "columns": groups, "value": p})


def two_factor(grid, per_sample):
    """grid: rows of the ToolPak's input, per_sample rows per level of the row factor."""
    levels, width = len(grid) // per_sample, len(grid[0])
    data = pd.DataFrame(
        [{"y": grid[r][c], "A": r // per_sample, "B": c} for r in range(len(grid)) for c in range(width)]
    )
    formula = "y ~ C(A)*C(B)" if per_sample > 1 else "y ~ C(A)+C(B)"
    frame = without_noise(quiet(lambda: anova_lm(smf.ols(formula, data).fit(), typ=1)), exact_error(grid, per_sample))
    labels = ["Sample", "Columns", "Interaction"] if per_sample > 1 else ["Rows", "Columns"]
    rows = source_rows(frame, labels, "Within" if per_sample > 1 else "Error")
    columns = [[row[c] for row in grid] for c in range(width)]
    ref = f"A1:{LETTERS[width - 1]}{len(grid)}"
    call = f"=ANOVA2({ref},{per_sample})" if per_sample > 1 else f"=ANOVA2({ref})"
    tables.append({"formula": call, "columns": columns, "values": [SOURCE_HEADER] + rows})


def exact_error(grid, per_sample):
    """The residual sum of squares in exact fractions: about the cell means with replication, the
    interaction (cell less row and column means plus the grand mean) without."""
    levels, width = len(grid) // per_sample, len(grid[0])
    cell = [[exact_mean([grid[r][c] for r in range(a * per_sample, (a + 1) * per_sample)]) for c in range(width)] for a in range(levels)]
    if per_sample > 1:
        return sum((Fraction(grid[r][c]) - cell[r // per_sample][c]) ** 2 for r in range(len(grid)) for c in range(width))
    rows = [exact_mean(row) for row in cell]
    columns = [exact_mean([row[c] for row in cell]) for c in range(width)]
    grand = exact_mean(rows)
    return sum((cell[a][c] - rows[a] - columns[c] + grand) ** 2 for a in range(levels) for c in range(width))


def sample(size, kind, shift, scale):
    if kind == "integer":
        return [float(rng.randint(0, 6)) for _ in range(size)]
    return [round(rng.gauss(shift, scale), 2) for _ in range(size)]


def generated_groups():
    kind = rng.choice(["normal", "normal", "integer"])
    count = rng.randint(2, 6)
    return [sample(rng.choice([2, 3, 4, 7, 12, 30]), kind, rng.choice([0, 1, 5]), rng.choice([0.5, 1, 4])) for _ in range(count)]


def generated_grid(per_sample):
    levels, width = rng.randint(2, 5), rng.randint(2, 5)
    effects = [[rng.gauss(0, 2) for _ in range(width)] for _ in range(levels)]
    return [[round(effects[r // per_sample][c] + rng.gauss(0, 1), 2) for c in range(width)] for r in range(levels * per_sample)]


ISSUE = [[23.0, 25, 21, 22, 27], [30.0, 28, 31, 27, 29], [24.0, 26, 25, 23, 28]]
one_way(ISSUE)
welch(ISSUE)
two_factor([[12, 18, 15], [14, 17, 16], [13, 19, 14], [14, 25, 15], [15, 24, 17], [16, 26, 16]], 3)
two_factor([[10, 12, 15], [11, 14, 16], [9, 12, 13], [12, 15, 18]], 1)

for groups in [
    [[1.0, 2.0], [3.0, 4.0]],
    [[5.0, 5.0, 5.0], [7.0, 7.0, 7.0]],
    [[1.0], [2.0, 3.0, 5.0]],
    [[2.0, 2.0, 2.0], [1.0, 4.0, 6.0], [3.0, 3.5]],
    [[1.0, 1.1], [3.0, 5.0], [2.0, 9.0, 4.0]],
]:
    one_way(groups)
    welch(groups)
two_factor([[1, 2], [1, 2], [3, 4], [3, 4]], 2)
two_factor([[1, 2], [3, 4]], 1)

for _ in range(30):
    groups = generated_groups()
    one_way(groups)
    welch(groups)
for _ in range(15):
    per_sample = rng.choice([1, 2, 3, 5])
    two_factor(generated_grid(per_sample), per_sample)

FIXTURES.joinpath("anova-reference.json").write_text(json.dumps({"cases": cases, "tables": tables}, indent=1) + "\n")
print(f"{len(cases)} cases, {len(tables)} tables")
