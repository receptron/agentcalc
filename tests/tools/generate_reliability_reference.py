# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "pandas==3.0.5", "pingouin==0.7.0", "statsmodels==0.15.0", "krippendorff==0.9.0"]
# ///
"""Reference answers for CRONBACH.ALPHA, ICC, FLEISS.KAPPA, KRIPPENDORFF.ALPHA and KENDALL.W.

Writes tests/engine/fixtures/reliability-reference.json, which tests/engine/test_reliability.ts compares
the engine against. Every table has subjects (units, objects) in rows and items (raters) in columns; null
is a blank cell.
- CRONBACH.ALPHA: pingouin.cronbach_alpha(nan_policy="listwise"). pingouin rounds its interval and takes n
  for it from the table before deletion, so the interval is recomputed here unrounded, by pingouin's own
  formula, with n the rows kept: 1 - (1 - alpha) * F.isf(tail, n - 1, (n - 1)(k - 1)).
- ICC: pingouin.intraclass_corr(nan_policy="omit") over the long form of the table, its whole table, with
  pingouin's display rounding of the interval turned off (options["round.column.CI95"] = None).
- FLEISS.KAPPA: statsmodels' fleiss_kappa(aggregate_raters(rows)) over the rows without a blank, or of the
  count table itself, method "fleiss" or "randolph".
- KRIPPENDORFF.ALPHA: krippendorff.alpha(reliability_data=table.T, level_of_measurement=level).
- KENDALL.W: scipy.stats.friedmanchisquare(*rows) (each row a treatment, each rater a block) over the
  complete rows, W = chi2 / (m (n - 1)), with the chi-square p value.
Regenerate with:  uv run tests/tools/generate_reliability_reference.py && yarn prettier --write tests/engine/fixtures/reliability-reference.json
"""

import json
import random
from pathlib import Path

import krippendorff
import numpy as np
import pandas as pd
import pingouin as pg
from scipy import stats
from statsmodels.stats.inter_rater import aggregate_raters, fleiss_kappa

SEED = 1662
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "reliability-reference.json"
TEXT = ["low", "mid", "high", "none", "Top"]

pg.options["round.column.CI95"] = None
rng = random.Random(SEED)
cases = []


def add(function, table, options, expected):
    cases.append({"function": function, "table": table, "options": options, "expected": expected})


def scored_table(n, k, noise, missing=0.0, digits=2):
    trait = [rng.gauss(0, 1) for _ in range(n)]
    bias = [rng.gauss(0, 0.5) for _ in range(k)]
    return [[None if rng.random() < missing else round(t + b + rng.gauss(0, noise), digits) for b in bias] for t in trait]


def complete(table):
    return [row for row in table if all(v is not None for v in row)]


def cronbach(table, confidence, detail):
    frame = pd.DataFrame(table, dtype=float)
    alpha, _ = pg.cronbach_alpha(data=frame, nan_policy="listwise", ci=confidence)
    rows = complete(table)
    n, k = len(rows), len(table[0])
    tail = (1 - confidence) / 2
    lower = 1 - (1 - alpha) * stats.f.isf(tail, n - 1, (n - 1) * (k - 1))
    upper = 1 - (1 - alpha) * stats.f.isf(1 - tail, n - 1, (n - 1) * (k - 1))
    options = ("" if confidence == 0.95 and not detail else f",{confidence}") + (",TRUE" if detail else "")
    expected = [["alpha", alpha], ["ci_lower", lower], ["ci_upper", upper], ["n", n], ["k", k]] if detail else alpha
    add("CRONBACH.ALPHA", table, options, expected)


def icc(table, kind):
    frame = pd.DataFrame(table, dtype=float)
    frame["target"] = range(len(table))
    long = frame.melt(id_vars="target", var_name="rater", value_name="score")
    result = pg.intraclass_corr(data=long, targets="target", raters="rater", ratings="score", nan_policy="omit")
    rows = [[r.Type, r.ICC, r.F, float(r.df1), float(r.df2), r.pval, float(r.CI95[0]), float(r.CI95[1])] for r in result.itertuples()]
    if kind is None:
        add("ICC", table, "", [["Type", "ICC", "F", "df1", "df2", "pval", "CI95 lower", "CI95 upper"], *rows])
    else:
        index = ["ICC1", "ICC2", "ICC3", "ICC1k", "ICC2k", "ICC3k"].index(kind)
        add("ICC", table, f',"{kind}"', rows[index][1])


def fleiss(table, method, counts):
    rows = complete(table)
    counted = np.array(rows) if counts else aggregate_raters(np.array(rows, dtype=object if isinstance(rows[0][0], str) else float))[0]
    options = (f',"{method}"' if method != "fleiss" or counts else "") + (",TRUE" if counts else "")
    add("FLEISS.KAPPA", table, options, float(fleiss_kappa(counted, method=method)))


def kripp(table, level):
    if any(isinstance(v, str) for row in table for v in row):
        data = np.array([[("nan" if v is None else v) for v in row] for row in table]).T
    else:
        data = np.array([[np.nan if v is None else v for v in row] for row in table], dtype=float).T
    options = "" if level == "nominal" else f',"{level}"'
    add("KRIPPENDORFF.ALPHA", table, options, float(krippendorff.alpha(reliability_data=data, level_of_measurement=level)))


def kendall(table, detail):
    rows = complete(table)
    m, n = len(rows[0]), len(rows)
    chi2, p = stats.friedmanchisquare(*[np.array(r, dtype=float) for r in rows])
    w = chi2 / (m * (n - 1))
    add("KENDALL.W", table, ",TRUE" if detail else "", [["W", w], ["statistic", chi2], ["df", n - 1], ["pvalue", p]] if detail else w)


for trial in range(8):
    table = scored_table(rng.randint(5, 40), rng.randint(2, 8), rng.uniform(0.3, 2), 0.05 if trial % 2 else 0.0)
    cronbach(table, 0.95, False)
    cronbach(table, rng.choice([0.9, 0.95, 0.99]), True)
for trial in range(8):
    table = scored_table(rng.randint(4, 30), rng.randint(2, 6), rng.uniform(0.2, 1.5), 0.05 if trial % 2 else 0.0)
    icc(table, None)
    icc(table, rng.choice(["ICC1", "ICC2", "ICC3", "ICC1k", "ICC2k", "ICC3k"]))
for trial in range(8):
    n, k, c = rng.randint(4, 30), rng.randint(2, 7), rng.randint(2, 5)
    table = [[rng.randrange(c) if rng.random() < 0.6 else (i % c) for _ in range(k)] for i in range(n)]
    if trial % 3 == 1:
        table = [[TEXT[v] for v in row] for row in table]
    if trial % 4 == 3:
        table[1][0] = None
    for method in ["fleiss", "randolph"]:
        fleiss(table, method, False)
    counts = aggregate_raters(np.array(complete([[v for v in row] for row in table]), dtype=object))[0].tolist()
    fleiss(counts, rng.choice(["fleiss", "randolph"]), True)
for trial in range(10):
    n, k = rng.randint(3, 25), rng.randint(2, 6)
    table = [[None if rng.random() < 0.15 else rng.choice([1, 2, 3, 4, 5, 7]) for _ in range(k)] for _ in range(n)]
    for level in ["nominal", "ordinal", "interval", "ratio"]:
        kripp(table, level)
    if trial % 3 == 0:
        kripp([[None if v is None else TEXT[v % 4] for v in row] for row in table], "nominal")
for trial in range(8):
    n, m = rng.randint(3, 15), rng.randint(2, 8)
    table = [[rng.randint(1, 5) if trial % 2 else round(rng.gauss(0, 1), 2) for _ in range(m)] for _ in range(n)]
    kendall(table, False)
    kendall(table, True)

# Hand-checkable cases: Fleiss' 1971 table shape, perfect agreement, Krippendorff's ratio with zeros.
add("FLEISS.KAPPA", [[1, 1, 1], [2, 2, 2], [1, 1, 1]], "", float(fleiss_kappa(aggregate_raters(np.array([[1, 1, 1], [2, 2, 2], [1, 1, 1]]))[0])))
kripp([[0, 0, 1], [2, 3, None], [0, 1, 1], [5, None, 4]], "ratio")

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
