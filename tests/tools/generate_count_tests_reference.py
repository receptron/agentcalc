# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for CHISQ.CONTINGENCY, CRAMERS.V, PROPORTIONS.ZTEST and MCNEMAR.TEST, from
scipy.stats and statsmodels.

Writes tests/engine/fixtures/count-tests-reference.json, which tests/engine/test_countTests.ts
compares the engine against. CHISQ.CONTINGENCY's table is scipy.stats.chi2_contingency's statistic,
pvalue, dof and expected_freq (Yates' correction on by default, applied only with one degree of
freedom); CRAMERS.V is scipy.stats.contingency.association(method="cramer"); PROPORTIONS.ZTEST is
the p value of statsmodels' proportions_ztest over two samples; MCNEMAR.TEST the p value of
statsmodels' mcnemar (exact and corrected by default).

Where scipy raises for a zero expected count, or answers NaN (a table of zeros, CRAMERS.V of a
single row or column, a pooled proportion of 0 or 1), the engine answers #DIV/0!; where scipy refuses a table that is not
whole (CRAMERS.V) the engine answers #NUM!. MCNEMAR.TEST without the exact test and with no
discordant pairs is #DIV/0!, where statsmodels answers NaN uncorrected and a p of 0 corrected.
Regenerate with:  uv run tests/tools/generate_count_tests_reference.py
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np
from scipy import stats
from scipy.stats.contingency import association
from statsmodels.stats.contingency_tables import mcnemar
from statsmodels.stats.proportion import proportions_ztest

SEED = 1227
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
DIV_ZERO = "#DIV/0!"
NUM = "#NUM!"

rng = random.Random(SEED)
cases = []
tables = []


def text(value):
    if isinstance(value, str):
        return value
    return DIV_ZERO if value is None or not math.isfinite(value) else repr(float(value))


def columns_of(table):
    return [[row[c] for row in table] for c in range(len(table[0]))]


def area(table):
    return f"A1:{LETTERS[len(table[0]) - 1]}{len(table)}"


def add(formula, columns, value):
    cases.append({"formula": formula, "columns": columns, "value": text(value)})


def flag(value):
    return "TRUE" if value else "FALSE"


def contingency_rows(table, correction):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            result = stats.chi2_contingency(np.array(table, dtype=float), correction=correction)
        except ValueError:
            return [[DIV_ZERO]]
    if not math.isfinite(result.statistic):
        return [[DIV_ZERO]]
    width = max(2, len(table[0]))
    pad = lambda row: row + [""] * (width - len(row))
    rows = [pad(["statistic", repr(float(result.statistic))]), pad(["pvalue", repr(float(result.pvalue))]), pad(["dof", repr(float(result.dof))])]
    return rows + [pad(["expected_freq"])] + [pad([repr(float(cell)) for cell in row]) for row in result.expected_freq]


def cramer(table, correction):
    if any(not float(cell).is_integer() for row in table for cell in row):
        return NUM
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            return float(association(np.array(table, dtype=int), method="cramer", correction=correction))
        except ValueError:
            return None


def table_cases(table):
    columns = columns_of(table)
    for correction in (None, True, False):
        argument = "" if correction is None else f",{flag(correction)}"
        tables.append({"formula": f"=CHISQ.CONTINGENCY({area(table)}{argument})", "columns": columns, "values": contingency_rows(table, correction is not False)})
        add(f"=CRAMERS.V({area(table)}{argument})", columns, cramer(table, correction is True))


def proportion_cases(successes, trials):
    columns = [successes, trials]
    for alternative in (None, "two-sided", "less", "greater", "smaller", "larger"):
        statsmodels_word = {"less": "smaller", "greater": "larger"}.get(alternative, alternative or "two-sided")
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            p = float(proportions_ztest(np.array(successes, dtype=float), np.array(trials, dtype=float), alternative=statsmodels_word)[1])
        argument = "" if alternative is None else f',"{alternative}"'
        add(f"=PROPORTIONS.ZTEST(A1:A2,B1:B2{argument})", columns, p)


def mcnemar_p(table, exact, correction):
    if not exact and table[0][1] + table[1][0] == 0:
        return None
    return float(mcnemar(np.array(table), exact=exact, correction=correction).pvalue)


def mcnemar_cases(table):
    columns = columns_of(table)
    add("=MCNEMAR.TEST(A1:B2)", columns, mcnemar_p(table, True, True))
    for exact in (True, False):
        for correction in (True, False):
            add(f"=MCNEMAR.TEST(A1:B2,{flag(exact)},{flag(correction)})", columns, mcnemar_p(table, exact, correction))


def random_table(rows, cols, top):
    return [[rng.randint(0, top) for _ in range(cols)] for _ in range(rows)]


ISSUE_TABLES = [
    [[10, 20], [30, 40]],
    [[120, 80], [95, 105]],
    [[10, 20, 5], [30, 40, 9]],
    [[5, 5], [5, 6]],
    [[0, 5], [3, 4]],
    [[1, 2, 3]],
    [[4], [7], [9]],
    [[0, 0], [3, 4]],
    [[0, 0, 0], [0, 0, 0]],
    [[10.5, 20], [30, 40.25]],
    [[1, 0], [0, 1]],
    [[25, 0, 3], [0, 30, 2], [4, 1, 40]],
    [[1000000, 1000250], [999000, 1001000]],
]
for table in ISSUE_TABLES:
    table_cases(table)
for _ in range(30):
    table_cases(random_table(rng.choice([2, 2, 3, 4]), rng.choice([2, 2, 3, 5]), rng.choice([3, 10, 60, 500])))

for successes, trials in [([15, 25], [100, 110]), ([120, 150], [1000, 1000]), ([0, 0], [100, 110]), ([50, 60], [50, 60]), ([30, 30], [100, 100]), ([0, 7], [40, 40]), ([1, 999], [1000, 1000])]:
    proportion_cases(successes, trials)
for _ in range(20):
    trials = [rng.choice([5, 40, 300, 5000]) for _ in range(2)]
    proportion_cases([rng.randint(0, n) for n in trials], trials)

for table in ([[10, 5], [3, 12]], [[10, 0], [0, 12]], [[10, 4], [4, 12]], [[794, 86], [150, 570]], [[3, 1], [0, 2]], [[0, 30000], [29500, 0]], [[0, 0], [0, 0]]):
    mcnemar_cases(table)
for _ in range(20):
    mcnemar_cases(random_table(2, 2, rng.choice([5, 30, 400])))

FIXTURES.mkdir(parents=True, exist_ok=True)
(FIXTURES / "count-tests-reference.json").write_text(json.dumps({"seed": SEED, "cases": cases, "tables": tables}, indent=2) + "\n")
print(f"{len(cases)} cases, {len(tables)} tables")
