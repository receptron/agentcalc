# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for BINOM.TEST and PROPORTION.CI, from scipy.stats and statsmodels.

Writes tests/engine/fixtures/proportion-inference-reference.json, which
tests/engine/test_proportionInference.ts compares the engine against. BINOM.TEST is the p value of
scipy.stats.binomtest(k, n, p, alternative); PROPORTION.CI's row is statsmodels'
proportion_confint(count, nobs, alpha, method), two-sided, with "wilson" written out or left as the
engine's default. The counts are drawn over small and large trials, with k = 0 and k = n, p at 0, 1
and k / n, and the alternatives and methods each.

Wilson's limits at k = 0 and k = n are exactly 0 and 1, where statsmodels' centre − spread leaves a
few ulps; the exact limit is written there (the engine takes the lower limit without the cancellation).
Where scipy answers NaN (a count below 0 or past its trials, no trials, p outside [0, 1]) the engine
answers #NUM!.
Regenerate with:  uv run tests/tools/generate_proportion_inference_reference.py
"""

import json
import math
import random
from pathlib import Path

from scipy import stats
from statsmodels.stats.proportion import proportion_confint

SEED = 1401
FIXTURES = Path(__file__).resolve().parents[1] / "engine" / "fixtures"
NUM = "#NUM!"
ALTERNATIVES = ["two-sided", "less", "greater"]
METHODS = ["wilson", "beta", "agresti_coull", "jeffreys", "normal"]
TRIAL_SIZES = [1, 2, 5, 12, 30, 100, 1000, 25000]

rng = random.Random(SEED)
cases = []
tables = []


def text(value):
    return NUM if value is None or not math.isfinite(value) else repr(float(value))


def rounded(value):
    return float(f"{value:.4g}")


def binom_case(k, n, p, alternative, written=True):
    value = stats.binomtest(k, n, p, alternative=alternative).pvalue if 0 <= k <= n and n >= 1 and 0 <= p <= 1 else None
    tail = f',"{alternative}"' if written else ""
    cases.append({"formula": f"=BINOM.TEST({k},{n},{p!r}{tail})", "columns": [[0]], "value": text(value)})


def interval_case(k, n, alpha, method, written=True):
    low, upp = proportion_confint(k, n, alpha=alpha, method=method)
    if method == "wilson":
        low, upp = (0.0 if k == 0 else low), (1.0 if k == n else upp)
    tail = f',{alpha!r},"{method}"' if written else ""
    tables.append({"formula": f"=PROPORTION.CI({k},{n}{tail})", "columns": [[0]], "values": [[text(low), text(upp)]]})


def draws():
    for n in TRIAL_SIZES:
        for k in sorted({0, n, rng.randint(0, n), rng.randint(0, n), n // 2}):
            yield k, n


for k, n in draws():
    for p in sorted({rounded(rng.random()), rounded(rng.uniform(0, 0.05)), 0.5, rounded(k / n)}):
        for alternative in ALTERNATIVES:
            binom_case(k, n, p, alternative)
    for alpha in [0.05, rounded(rng.uniform(0.001, 0.5))]:
        for method in METHODS:
            interval_case(k, n, alpha, method)

for k, n, p in [(7, 20, 0.5), (0, 12, 0.0), (3, 12, 0.0), (12, 12, 1.0), (5, 12, 1.0), (2, 4, 0.5), (1, 3, 0.25)]:
    binom_case(k, n, p, "two-sided", written=False)
for k, n in [(7, 20), (0, 9), (9, 9), (1, 1000)]:
    interval_case(k, n, 0.05, "wilson", written=False)
for formula in ["=BINOM.TEST(21,20,0.5)", "=BINOM.TEST(-1,20,0.5)", "=BINOM.TEST(0,0,0.5)", "=BINOM.TEST(3,20,1.5)", "=BINOM.TEST(3,20,-0.1)"]:
    cases.append({"formula": formula, "columns": [[0]], "value": NUM})

FIXTURES.joinpath("proportion-inference-reference.json").write_text(json.dumps({"cases": cases, "tables": tables}, indent=1) + "\n")
print(f"{len(cases)} cases, {len(tables)} tables")
