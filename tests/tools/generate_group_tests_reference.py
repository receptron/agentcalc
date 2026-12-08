# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference p values for KRUSKAL.TEST, LEVENE.TEST, BARTLETT.TEST, FISHER.TEST, TTEST.1SAMP and
TUKEY.HSD, from scipy.stats and statsmodels.

Writes tests/engine/fixtures/group-tests-reference.json, which tests/engine/test_groupTests.ts
compares the engine against. Each value is what scipy.stats.kruskal, levene (each centre),
bartlett, fisher_exact (each alternative) and ttest_1samp (two-sided, and the one tail beyond |t|
that T.TEST reports) answer by default. TUKEY.HSD's table is statsmodels' pairwise_tukeyhsd layout
(group1, group2, meandiff = mean of group2 less group1, p-adj, lower, upper, reject at 0.05) with
the p values and the 95% interval of scipy.stats.tukey_hsd; statsmodels' meandiff and interval are
checked to agree.

Where scipy answers NaN (an empty group, every value equal, no spread), or refuses (BARTLETT.TEST's
and TUKEY.HSD's groups of fewer than two values), the engine answers #DIV/0!; where the statistic is
infinite (LEVENE.TEST's distances, or BARTLETT.TEST's values, not varying within some group while
the groups differ) scipy and the engine answer 0; TTEST.1SAMP over
values that never vary is #DIV/0! as T.TEST answers it, where scipy answers 0 or NaN.
Regenerate with:  python3 tests/tools/generate_group_tests_reference.py
(or uv run tests/tools/generate_group_tests_reference.py)
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np
from scipy import stats
from statsmodels.stats.multicomp import pairwise_tukeyhsd

SEED = 1093
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
DIV_ZERO = "#DIV/0!"
ALPHA = 0.05

rng = random.Random(SEED)
cases = []
tables = []


def text(value):
    return DIV_ZERO if value is None or not math.isfinite(value) else repr(float(value))


def ranges(groups):
    return ",".join(f"{LETTERS[i]}1:{LETTERS[i]}{max(len(g), 1)}" for i, g in enumerate(groups))


def add(formula, columns, value):
    cases.append({"formula": formula, "columns": columns, "value": text(value)})


def scipy_value(call):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            return float(call().pvalue)
        except ValueError:
            return None


def no_spread(groups):
    return all(len(set(g)) <= 1 for g in groups)


def group_cases(groups):
    refs = ranges(groups)
    samples = [np.array(g, dtype=float) for g in groups]
    add(f"=KRUSKAL.TEST({refs})", groups, scipy_value(lambda: stats.kruskal(*samples)))
    for center in ("median", "mean", "trimmed"):
        add(f'=LEVENE.TEST({refs},"{center}")', groups, scipy_value(lambda: stats.levene(*samples, center=center)))
    bartlett = None if any(len(g) < 2 for g in groups) else scipy_value(lambda: stats.bartlett(*samples))
    add(f"=BARTLETT.TEST({refs})", groups, bartlett)


def tukey_table(groups):
    if any(len(g) < 2 for g in groups) or no_spread(groups):
        return [[DIV_ZERO]]
    result = stats.tukey_hsd(*groups)
    interval = result.confidence_interval(confidence_level=1 - ALPHA)
    labels = np.concatenate([[i + 1] * len(g) for i, g in enumerate(groups)])
    summary = pairwise_tukeyhsd(np.concatenate(groups), labels, alpha=ALPHA)
    rows = [["group1", "group2", "meandiff", "p-adj", "lower", "upper", "reject"]]
    for index, (i, j) in enumerate((i, j) for i in range(len(groups)) for j in range(i + 1, len(groups))):
        diff, lower, upper = -result.statistic[i, j], -interval.high[i, j], -interval.low[i, j]
        assert math.isclose(diff, summary.meandiffs[index], rel_tol=1e-9, abs_tol=1e-12)
        assert math.isclose(lower, summary.confint[index][0], rel_tol=1e-3, abs_tol=1e-6)
        p = float(result.pvalue[i, j])
        rows.append([repr(float(i + 1)), repr(float(j + 1)), repr(float(diff)), repr(p), repr(float(lower)), repr(float(upper)), "TRUE" if p < ALPHA else "FALSE"])
    return rows


def add_tukey(groups):
    tables.append({"formula": f"=TUKEY.HSD({ranges(groups)})", "columns": groups, "values": tukey_table(groups)})


def t_cases(values, mu):
    refs = f"A1:A{len(values)}"
    if len(values) < 2 or len(set(values)) == 1:
        two = one = None
    else:
        two = scipy_value(lambda: stats.ttest_1samp(values, mu))
        result = stats.ttest_1samp(values, mu, alternative="greater" if np.mean(values) > mu else "less")
        one = float(result.pvalue)
    add(f"=TTEST.1SAMP({refs},{mu})", [values], two)
    add(f"=TTEST.1SAMP({refs},{mu},1)", [values], one)


def fisher_cases(table):
    flat = [table[0][0], table[0][1], table[1][0], table[1][1]]
    columns = [[flat[0], flat[2]], [flat[1], flat[3]]]
    for alternative in ("two-sided", "less", "greater"):
        add(f'=FISHER.TEST(A1:B2,"{alternative}")', columns, stats.fisher_exact(table, alternative=alternative).pvalue)


def sample(size, kind, shift=0.0, scale=1.0):
    if kind == "integer":
        return [float(rng.randint(0, 5)) for _ in range(size)]
    if kind == "constant":
        return [3.0] * size
    return [round(rng.gauss(shift, scale), 1) for _ in range(size)]


def generated_groups():
    count = rng.randint(2, 5)
    kind = rng.choice(["normal", "normal", "integer"])
    sizes = [rng.choice([2, 3, 5, 8, 12, 25]) for _ in range(count)]
    return [sample(size, kind, shift=rng.choice([0, 0.5, 2]), scale=rng.choice([0.5, 1, 3])) for size in sizes]


ISSUE = [[6, 8, 7, 9, 7.5], [4, 5, 3, 6, 2], [9, 14, 10, 12, 15]]
group_cases(ISSUE)
add_tukey(ISSUE)
for groups in [
    [[1.0, 1.0], [1.0, 1.0]],
    [[1.0], [2.0]],
    [[1.0], [2.0, 3.0, 5.0]],
    [[1.0, 1.0, 1.0], [2.0, 3.0, 5.0]],
    [[1.0, 2.0], [3.0, 4.0]],
    [[5.0, 5.0, 5.0], [7.0, 7.0, 7.0]],
    [[1.0, 1.1], [3.0, 5.0]],
    [[5.0], [3.0, 7.0]],
    [[1e150, 1.1e150], [1e-150, 2e-150]],
    [[2.0, 2.0, 2.0], [1.0, 4.0, 6.0], [3.0, 3.5]],
]:
    group_cases(groups)
for _ in range(40):
    group_cases(generated_groups())
for _ in range(10):
    add_tukey([g for g in generated_groups() if len(g) >= 2] or [[1.0, 2.0], [3.0, 5.0]])
add_tukey([[1.0, 2.0], [1.0, 2.0]])
add_tukey([[1.0], [2.0, 3.0]])

t_cases([5.1, 4.9, 5.3, 5.5, 4.8], 5)
t_cases([5.0, 5.0, 5.0], 4)
t_cases([5.0], 4)
for _ in range(20):
    t_cases(sample(rng.choice([2, 3, 6, 15, 40]), "normal", shift=1.0, scale=2.0), rng.choice([0, 1, 2.5]))

fisher_cases([[8, 2], [1, 5]])
for table in ([[0, 0], [1, 5]], [[3, 0], [0, 3]], [[5, 5], [5, 5]], [[500, 120], [430, 210]], [[1, 2000], [12, 1800]], [[0, 7], [9, 0]]):
    fisher_cases(table)
for _ in range(25):
    top = rng.choice([5, 20, 60, 300])
    fisher_cases([[rng.randint(0, top), rng.randint(0, top)], [rng.randint(0, top), rng.randint(0, top)]])

FIXTURES.mkdir(parents=True, exist_ok=True)
(FIXTURES / "group-tests-reference.json").write_text(json.dumps({"seed": SEED, "cases": cases, "tables": tables}, indent=2) + "\n")
print(f"{len(cases)} cases, {len(tables)} tables")
