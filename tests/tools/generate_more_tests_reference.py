# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for NORMAL.TEST, SKEW.TEST, KURT.TEST, FLIGNER.TEST, MOOD.TEST, ANSARI.TEST,
BRUNNERMUNZEL.TEST, COCHRANQ.TEST, TREND.TEST, MANTELHAENSZEL.TEST, WHITE.TEST, RESET.TEST and
GOLDFELDQUANDT.TEST, from scipy.stats and statsmodels.

Writes tests/engine/fixtures/more-tests-reference.json, which tests/engine/test_moreTests.ts compares
the engine against. The sample tests are asked for their detail (statistic, p value and, for Cochran's
Q, df): scipy.stats' normaltest, skewtest, kurtosistest, fligner, mood, ansari and brunnermunzel with
their defaults and each alternative, statsmodels' cochrans_q and Table(table).test_ordinal_association
(z and p). MANTELHAENSZEL.TEST is StratifiedTable: oddsratio_pooled, test_null_odds(correction) and
test_equal_odds(). WHITE.TEST is het_white(resid, add_constant(x)); RESET.TEST linear_reset(OLS(y,
add_constant(x)).fit(), power, use_f=…); GOLDFELDQUANDT.TEST het_goldfeldquandt(y, add_constant(x), idx,
split, drop, alternative), idx counting x's columns from 1 in the formula.
One departure: ANSARI.TEST's exact p value (both samples below 55 values, no ties) is counted here in
exact integers; scipy's floating-point recursion can differ from it in the eighth digit, so the fixture
records the exact count's p value after checking scipy's is within ANSARI_SCIPY_TOLERANCE of it.
Where scipy answers NaN for too few values (normaltest and skewtest below 8, kurtosistest below 5) the
engine answers #N/A; for every other NaN it answers #DIV/0!.
Regenerate with:  uv run tests/tools/generate_more_tests_reference.py
"""

import json
import math
from fractions import Fraction
from math import comb
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from scipy import stats
from statsmodels.stats.contingency_tables import StratifiedTable, Table, cochrans_q
from statsmodels.stats.diagnostic import het_goldfeldquandt, het_white, linear_reset

SEED = 1663
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "more-tests-reference.json"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
ALTERNATIVES = ["two-sided", "less", "greater"]
ANSARI_EXACT_LIMIT = 55
ANSARI_SCIPY_TOLERANCE = 1e-7

rng = random.Random(SEED)
np_rng = np.random.default_rng(SEED)
cases = []


def cell(value, missing="#DIV/0!"):
    if isinstance(value, str):
        return value
    value = float(value)
    return value if math.isfinite(value) else missing


def detail(statistic, pvalue, df=None, missing="#DIV/0!"):
    if not math.isfinite(float(statistic)) and not math.isfinite(float(pvalue)):
        return [[missing]]
    rows = [["statistic", cell(statistic)], ["pvalue", cell(pvalue)]]
    return rows if df is None else rows + [["df", float(df)]]


def sheet(columns):
    height = max(len(column) for column in columns)
    return [[column[r] if r < len(column) else "" for column in columns] for r in range(height)]


def refs(columns):
    return [f"{LETTERS[i]}1:{LETTERS[i]}{len(column)}" for i, column in enumerate(columns)]


def add(formula, rows, expected):
    cases.append({"formula": formula, "rows": rows, "expected": expected})


def sample(n, kind):
    if kind == "normal":
        values = np_rng.normal(3, 2, size=n)
    elif kind == "skewed":
        values = np_rng.exponential(2, size=n)
    elif kind == "heavy":
        values = np_rng.standard_t(3, size=n)
    else:
        values = np_rng.integers(0, 6, size=n).astype(float)
    return [round(float(v), 3) for v in values]


def option_text(alternative):
    return "" if alternative is None else f',"{alternative}"'


def normality_cases():
    for n in [8, 9, 12, 20, 33, 60, 150, 400]:
        for kind in ["normal", "skewed", "heavy", "ties"]:
            values = sample(n, kind)
            r = stats.normaltest(values)
            add(f"=NORMAL.TEST(A1:A{n},TRUE)", sheet([values]), detail(r.statistic, r.pvalue))
            alternative = rng.choice(ALTERNATIVES)
            r = stats.skewtest(values, alternative=alternative)
            add(f'=SKEW.TEST(A1:A{n},"{alternative}",TRUE)', sheet([values]), detail(r.statistic, r.pvalue))
            r = stats.kurtosistest(values, alternative=alternative)
            add(f'=KURT.TEST(A1:A{n},"{alternative}",TRUE)', sheet([values]), detail(r.statistic, r.pvalue))
    for n in [5, 6, 7]:
        values = sample(n, "normal")
        add(f"=NORMAL.TEST(A1:A{n})", sheet([values]), [["#N/A"]])
        add(f"=SKEW.TEST(A1:A{n})", sheet([values]), [["#N/A"]])
        r = stats.kurtosistest(values)
        add(f"=KURT.TEST(A1:A{n},,TRUE)", sheet([values]), detail(r.statistic, r.pvalue))
    values = sample(40, "skewed")
    add("=NORMAL.TEST(A1:A40)", sheet([values]), [[float(stats.normaltest(values).pvalue)]])
    add("=NORMAL.TEST(A1:A10)", sheet([[2.5] * 10]), [["#DIV/0!"]])


def scaled(n, scale, kind):
    values = np_rng.normal(0, scale, size=n) if kind != "ties" else np_rng.integers(-4, 5, size=n) * scale
    return [round(float(v), 3) for v in values]


def ansari_counts(n, total):
    symmetric = [min(i, total - i + 1) for i in range(1, total + 1)]
    largest = sum(sorted(symmetric)[-n:])
    counts = [[0] * (largest + 1) for _ in range(n + 1)]
    counts[0][0] = 1
    for rank in symmetric:
        for chosen in range(n, 0, -1):
            row, below = counts[chosen], counts[chosen - 1]
            for total_rank in range(largest, rank - 1, -1):
                row[total_rank] += below[total_rank - rank]
    return counts[n]


def ansari(x, y, alternative="two-sided"):
    result = stats.ansari(x, y, alternative=alternative)
    exact = len(x) < ANSARI_EXACT_LIMIT and len(y) < ANSARI_EXACT_LIMIT and len(set(x + y)) == len(x + y)
    if not exact:
        return result.statistic, result.pvalue
    counts, statistic = ansari_counts(len(x), len(x) + len(y)), int(result.statistic)
    whole = comb(len(x) + len(y), len(x))
    at_most, at_least = Fraction(sum(counts[: statistic + 1]), whole), Fraction(sum(counts[statistic:]), whole)
    pvalue = {"greater": at_most, "less": at_least}.get(alternative, min(1, 2 * min(at_most, at_least)))
    assert abs(float(pvalue) - result.pvalue) <= ANSARI_SCIPY_TOLERANCE * max(result.pvalue, 1e-300)
    return result.statistic, float(pvalue)


def two_sample_cases():
    for _ in range(14):
        kind = rng.choice(["plain", "ties"])
        x = scaled(rng.randint(3, 30), 1.0, kind)
        y = scaled(rng.randint(3, 30), rng.choice([1.0, 2.5]), kind)
        rows = sheet([x, y])
        a, b = refs([x, y])
        for alternative in ALTERNATIVES:
            for name, test in [("MOOD", stats.mood), ("BRUNNERMUNZEL", stats.brunnermunzel)]:
                r = test(x, y, alternative=alternative)
                add(f'={name}.TEST({a},{b},"{alternative}",TRUE)', rows, detail(r.statistic, r.pvalue))
            add(f'=ANSARI.TEST({a},{b},"{alternative}",TRUE)', rows, detail(*ansari(x, y, alternative)))
    for sizes in [(60, 40), (54, 54), (55, 20), (3, 2), (2, 2)]:
        x, y = scaled(sizes[0], 1.0, "plain"), scaled(sizes[1], 1.8, "plain")
        a, b = refs([x, y])
        add(f"=ANSARI.TEST({a},{b},,TRUE)", sheet([x, y]), detail(*ansari(x, y)))
        r = stats.mood(x, y)
        add(f"=MOOD.TEST({a},{b},,TRUE)", sheet([x, y]), detail(r.statistic, r.pvalue))
        r = stats.brunnermunzel(x, y)
        add(f"=BRUNNERMUNZEL.TEST({a},{b},,TRUE)", sheet([x, y]), detail(r.statistic, r.pvalue))


def fligner_cases():
    for _ in range(10):
        groups = [scaled(rng.randint(2, 25), rng.choice([1.0, 2.0]), rng.choice(["plain", "ties"])) for _ in range(rng.randint(2, 4))]
        ranges = ",".join(refs(groups))
        for center in ["median", "mean", "trimmed"]:
            r = stats.fligner(*groups, center=center)
            add(f'=FLIGNER.TEST({ranges},"{center}",TRUE)', sheet(groups), detail(r.statistic, r.pvalue))
    groups = [[1.0, 1.0, 1.0], [2.0, 2.0]]
    add("=FLIGNER.TEST(A1:A3,B1:B2)", sheet(groups), [["#DIV/0!"]])


def table_range(rows, columns, start=0):
    return f"{LETTERS[start]}1:{LETTERS[start + columns - 1]}{rows}"


def table_cases():
    for _ in range(8):
        subjects, treatments = rng.randint(6, 30), rng.randint(2, 5)
        table = (np_rng.random((subjects, treatments)) < np_rng.uniform(0.2, 0.8, size=treatments)).astype(float)
        r = cochrans_q(table)
        add(f"=COCHRANQ.TEST({table_range(subjects, treatments)},TRUE)", table.tolist(), detail(r.statistic, r.pvalue, r.df))
    for _ in range(8):
        rows, columns = rng.choice([2, 2, 3]), rng.randint(2, 6)
        table = np_rng.integers(0, 30, size=(rows, columns)).astype(float)
        scores = None if rng.random() < 0.5 else [float(v) for v in sorted(np_rng.choice(range(1, 20), size=columns, replace=False))]
        r = Table(table).test_ordinal_association(col_scores=None if scores is None else np.array(scores))
        grid = table.tolist() + ([scores] if scores else [])
        score_ref = "" if scores is None else table_range(rows + 1, columns).replace("1:", f"{rows + 1}:", 1)
        add(f"=TREND.TEST({table_range(rows, columns)},{score_ref},TRUE)", grid, detail(r.zscore, r.pvalue))
    for _ in range(8):
        strata = rng.randint(2, 7)
        counts = np_rng.integers(1, 40, size=(strata, 4)).astype(float)
        st = StratifiedTable([row.reshape(2, 2) for row in counts])
        correction = rng.random() < 0.5
        null, equal = st.test_null_odds(correction=correction), st.test_equal_odds()
        expected = [
            ["pooled odds ratio", cell(st.oddsratio_pooled)],
            ["statistic", cell(null.statistic)],
            ["pvalue", cell(null.pvalue)],
            ["equal odds statistic", cell(equal.statistic)],
            ["equal odds pvalue", cell(equal.pvalue)],
        ]
        add(f"=MANTELHAENSZEL.TEST(A1:D{strata},{'TRUE' if correction else 'FALSE'})", counts.tolist(), expected)


def regression_data(n, width, heteroskedastic):
    x = np_rng.normal(size=(n, width)) * np_rng.uniform(0.5, 3, size=width)
    noise = np_rng.normal(size=n) * (1 + (np.abs(x[:, 0]) if heteroskedastic else 0))
    y = 1.5 + x @ np_rng.uniform(-2, 2, size=width) + 0.3 * x[:, 0] ** 2 * heteroskedastic + noise
    return [round(float(v), 4) for v in y], [[round(float(v), 4) for v in row] for row in x]


def regression_ref(n, width):
    return f"A1:A{n}", f"B1:{LETTERS[width]}{n}"


def regression_cases():
    for _ in range(10):
        n, width = rng.randint(20, 80), rng.randint(1, 3)
        y, x = regression_data(n, width, rng.random() < 0.5)
        rows = [[y[r], *x[r]] for r in range(n)]
        yr, xr = regression_ref(n, width)
        design = sm.add_constant(np.array(x), has_constant="add")
        fit = sm.OLS(np.array(y), design).fit()
        lm, lmp, f, fp = het_white(fit.resid, design)
        add(f"=WHITE.TEST({yr},{xr})", rows, [["LM statistic", lm], ["LM p-value", lmp], ["F-statistic", f], ["F p-value", fp]])
        power, use_f = rng.choice([2, 3, 4]), rng.random() < 0.5
        r = linear_reset(fit, power=power, use_f=use_f)
        expected = [["statistic", float(r.statistic)], ["pvalue", float(r.pvalue)], ["df", float(power - 1)]]
        if use_f:
            expected.append(["df_denom", float(r.df_denom)])
        add(f"=RESET.TEST({yr},{xr},{power},{'TRUE' if use_f else 'FALSE'})", rows, expected)
        idx = rng.choice([None, 1, width])
        split = rng.choice([None, 0.4, n // 3])
        drop = rng.choice([None, 0.2, 3])
        alternative = rng.choice(["increasing", "decreasing", "two-sided"])
        g = het_goldfeldquandt(np.array(y), design, idx=idx, split=split, drop=drop, alternative=alternative, result_object=True)
        args = ["" if v is None else str(v) for v in [idx, split, drop]]
        add(f'=GOLDFELDQUANDT.TEST({yr},{xr},{",".join(args)},"{alternative}")', rows, [["statistic", float(g.fval)], ["pvalue", float(g.pval)]])
    n = 40
    y, x = regression_data(n, 2, True)
    binary = [[row[0], float(r % 2)] for r, row in enumerate(x)]
    design = sm.add_constant(np.array(binary), has_constant="add")
    fit = sm.OLS(np.array(y), design).fit()
    lm, lmp, f, fp = het_white(fit.resid, design)
    add("=WHITE.TEST(A1:A40,B1:C40)", [[y[r], *binary[r]] for r in range(n)], [["LM statistic", lm], ["LM p-value", lmp], ["F-statistic", f], ["F p-value", fp]])
    # The fit is exactly x, so fitted² is the x² column: a power the design already spans adds nothing.
    y, x = [2.0, -1.0, 6.0, 3.0, 5.0, 6.0], [[float(v), float(v * v)] for v in range(1, 7)]
    fit = sm.OLS(np.array(y), sm.add_constant(np.array(x), has_constant="add")).fit()
    for power, use_f in [(2, False), (2, True), (3, False), (3, True)]:
        r = linear_reset(fit, power=power, use_f=use_f)
        expected = [["statistic", float(r.statistic)], ["pvalue", float(r.pvalue)], ["df", float(power - 1)]]
        if use_f:
            expected.append(["df_denom", float(r.df_denom)])
        add(f"=RESET.TEST(A1:A6,B1:C6,{power},{'TRUE' if use_f else 'FALSE'})", [[y[r], *x[r]] for r in range(6)], expected)


with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    normality_cases()
    two_sample_cases()
    fligner_cases()
    table_cases()
    regression_cases()

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
