# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy==2.3.5", "scipy==1.18.1"]
# ///
"""Reference results for the detail flag and the one-sided alternatives of the hypothesis tests.

Writes tests/engine/fixtures/test-statistics-reference.json, which tests/engine/test_testStatistics.ts
compares the engine against: each "table" is the spill of a test asked for its detail (statistic,
pvalue and, for the t-tests, df), read off the scipy.stats result object.
Regenerate with:  uv run tests/tools/generate_test_statistics_reference.py
"""

import json
import math
import random
from pathlib import Path

import numpy as np
from scipy import stats

SEED = 1481
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "test-statistics-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
ALTERNATIVES = ["two-sided", "less", "greater"]
rng = random.Random(SEED)
tables = []


def text(value):
    value = float(value)
    if math.isnan(value):
        return "#DIV/0!"
    return repr(value) if math.isfinite(value) else "#NUM!"


def ranges(columns):
    return ",".join(f"{LETTERS[i]}1:{LETTERS[i]}{len(column)}" for i, column in enumerate(columns))


def rows(result, df=False):
    out = [["statistic", text(result.statistic)], ["pvalue", text(result.pvalue)]]
    return out + [["df", text(result.df)]] if df else out


def add(formula, columns, result, df=False):
    tables.append({"formula": formula, "columns": columns, "values": rows(result, df)})


def sample(size, shift=0.0, digits=6, scale=1.0):
    return [round(rng.gauss(shift, scale), digits) for _ in range(size)]


def two_sample_cases():
    for m, n, digits in [(5, 7, 6), (8, 8, 6), (12, 15, 6), (14, 11, 0), (40, 35, 1)]:
        x, y = sample(m, 0.0, digits, 3.0), sample(n, 0.6, digits, 3.0)
        for alternative in ALTERNATIVES:
            arg = f'"{alternative}"'
            add(f"=MANNWHITNEY.TEST({ranges([x, y])},{arg},TRUE)", [x, y], stats.mannwhitneyu(x, y, alternative=alternative))
            if digits == 6:
                add(f"=KS.TEST({ranges([x, y])},{arg},TRUE)", [x, y], stats.ks_2samp(x, y, alternative=alternative))


def wilcoxon_cases():
    for n, digits in [(9, 6), (16, 6), (20, 0), (60, 6)]:
        x, y = sample(n, 0.4, digits, 2.0), sample(n, 0.0, digits, 2.0)
        for alternative in ALTERNATIVES:
            arg = f'"{alternative}"'
            add(f"=WILCOXON.TEST({ranges([x, y])},{arg},TRUE)", [x, y], stats.wilcoxon(x, y, alternative=alternative))
            add(f"=WILCOXON.TEST({ranges([x])},{arg},TRUE)", [x], stats.wilcoxon(x, alternative=alternative))


def group_cases():
    for sizes in [(6, 7, 8), (10, 10, 12, 9), (5, 5)]:
        groups = [sample(size, 0.3 * i, 4, 1.0 + 0.4 * i) for i, size in enumerate(sizes)]
        span = ranges(groups)
        add(f"=KRUSKAL.TEST({span},TRUE)", groups, stats.kruskal(*groups))
        add(f"=BARTLETT.TEST({span},TRUE)", groups, stats.bartlett(*groups))
        add(f"=ANOVA.TEST({span},TRUE)", groups, stats.f_oneway(*groups))
        add(f'=ANOVA.TEST({span},"welch",TRUE)', groups, stats.f_oneway(*groups, equal_var=False))
        for center in ["median", "mean", "trimmed"]:
            add(f'=LEVENE.TEST({span},"{center}",TRUE)', groups, stats.levene(*groups, center=center))
        add(f"=LEVENE.TEST({span},TRUE)", groups, stats.levene(*groups))
    blocks = [sample(12, 0.2 * i, 1) for i in range(4)]
    add(f"=FRIEDMAN.TEST({ranges(blocks)},TRUE)", blocks, stats.friedmanchisquare(*blocks))


def fisher_cases():
    for table in [[[12, 5], [3, 9]], [[8, 2], [1, 5]], [[3, 0], [2, 4]], [[0, 0], [2, 4]], [[20, 31], [17, 9]]]:
        literal = "{" + ";".join(",".join(str(c) for c in row) for row in table) + "}"
        for alternative in ALTERNATIVES:
            add(f'=FISHER.TEST({literal},"{alternative}",TRUE)', [[0]], stats.fisher_exact(table, alternative=alternative))


def t_cases():
    for m, n in [(6, 9), (15, 12), (30, 30)]:
        x, y = sample(m, 0.5, 4, 1.0), sample(n, 0.0, 4, 2.0)
        for alternative in ALTERNATIVES:
            tails = "2" if alternative == "two-sided" else f'"{alternative}"'
            add(f"=TTEST.1SAMP({ranges([x])},0.2,{tails},TRUE)", [x], stats.ttest_1samp(x, 0.2, alternative=alternative), df=True)
            add(f"=T.TEST({ranges([x, y])},{tails},2,TRUE)", [x, y], stats.ttest_ind(x, y, alternative=alternative), df=True)
            add(f"=T.TEST({ranges([x, y])},{tails},3,TRUE)", [x, y], stats.ttest_ind(x, y, equal_var=False, alternative=alternative), df=True)
            paired = y[:m] if n >= m else y + sample(m - n)
            add(f"=T.TEST({ranges([x, paired])},{tails},1,TRUE)", [x, paired], stats.ttest_rel(x, paired, alternative=alternative), df=True)


def shapiro_cases():
    for n in [3, 5, 11, 12, 30, 200]:
        x = sample(n, 0.0, 6, 1.0) if n != 200 else [round(rng.expovariate(1.0), 6) for _ in range(n)]
        add(f"=SHAPIRO.TEST({ranges([x])},TRUE)", [x], stats.shapiro(x))


two_sample_cases()
wilcoxon_cases()
group_cases()
fisher_cases()
t_cases()
shapiro_cases()
OUT.write_text(json.dumps({"seed": SEED, "tables": tables}, indent=2) + "\n")
print(f"{len(tables)} tables")
