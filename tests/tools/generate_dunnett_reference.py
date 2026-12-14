# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference tables for DUNNETT.TEST, from scipy.stats.dunnett.

Writes tests/engine/fixtures/dunnett-reference.json, which tests/engine/test_dunnett.ts compares the engine
against. Each case is a control (the first group), treatments and an alternative; each row is a treatment's
group number (the control is 1), diff (its mean less the control's, from the exact fractions), statistic,
pval, and the 95% simultaneous interval's lower and upper (null where the alternative leaves it open).
The fixture includes a case whose groups are so unequal that the tail lies far out in the shared normal.

scipy's statistic is taken as it is. Its p value and interval come from randomised quasi-Monte Carlo, good
to a few digits only, so the fixture holds a deterministic value instead: the same multivariate t tail
integrated by nested quadrature here (over s = sqrt(chi2/df) by scipy's quad, over the shared normal by
Gauss-Legendre panels), with the critical value its brentq root. Each is checked against scipy's own: the p
value within RQMC_P_TOLERANCE, the critical value (scipy's allowance over the standard error, on either
side the alternative bounds) within scipy's 1% confidence tolerance.
Regenerate with:  uv run tests/tools/generate_dunnett_reference.py
"""

import json
import math
import random
from fractions import Fraction
from pathlib import Path

import numpy as np
from scipy import integrate, optimize, special, stats

SEED = 1725
RQMC_P_TOLERANCE = 2e-4
CRITICAL_TOLERANCE = 1e-2
ALPHA = 0.05
NORMAL_REACH = 12.0
PANEL_NODES = 64
PANELS = 48
ALTERNATIVES = ["two-sided", "less", "greater"]
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "dunnett-reference.json"

NODES, WEIGHTS = np.polynomial.legendre.leggauss(PANEL_NODES)


def scale_density(s, df):
    h = df / 2
    return math.exp(math.log(2) + h * math.log(h) - special.gammaln(h) + (df - 1) * math.log(s) - h * s * s)


@np.errstate(divide="ignore")
def tail_given(bound, shared, own, side):
    # Given the comparison past its bound, W sits near shared * bound: the panels reach past each such peak.
    reach = NORMAL_REACH + float(np.max(shared)) * abs(bound)
    edges = np.linspace(-reach, reach, PANELS + 1)
    peaks = np.concatenate([shared * bound, -shared * bound])
    turns = np.concatenate([bound / shared, -bound / shared, peaks - 1, peaks, peaks + 1])
    edges = np.unique(np.concatenate([edges, turns[np.abs(turns) < reach]]))
    low, high = edges[:-1, None], edges[1:, None]
    w = (low + high) / 2 + (high - low) / 2 * NODES[None, :]
    weight = (high - low) / 2 * WEIGHTS[None, :]
    w = w.ravel()[:, None]
    above = stats.norm.sf((bound - shared[None, :] * w) / own[None, :])
    outside = above if side == "greater" else np.minimum(1, above + stats.norm.sf((bound + shared[None, :] * w) / own[None, :]))
    inside = -np.expm1(np.log1p(-outside).sum(axis=1))
    return float((weight.ravel() * stats.norm.pdf(w.ravel()) * inside).sum())


def tail(c, shared, own, df, side):
    if side == "two-sided" and c <= 0:
        return 1.0
    value, _ = integrate.quad(lambda s: scale_density(s, df) * tail_given(c * s, shared, own, side), 0, np.inf, epsabs=0, epsrel=1e-12, limit=400)
    return min(1.0, max(0.0, value))


def side_and_bound(alternative, statistic):
    if alternative == "two-sided":
        return "two-sided", abs(statistic)
    return "greater", (-statistic if alternative == "less" else statistic)


def exact_mean(values):
    return sum(Fraction(v) for v in values) / len(values)


def rows_of(groups, alternative):
    control, treatments = groups[0], groups[1:]
    res = stats.dunnett(*[np.array(t) for t in treatments], control=np.array(control), alternative=alternative, rng=np.random.default_rng(SEED))
    sizes = np.array([len(t) for t in treatments], dtype=float)
    shared = np.sqrt(sizes / (sizes + len(control)))
    own = np.sqrt(len(control) / (sizes + len(control)))
    df = sum(len(g) for g in groups) - len(groups)
    side = "two-sided" if alternative == "two-sided" else "greater"
    critical = optimize.brentq(lambda c: math.log(tail(c, shared, own, df, side)) - math.log(ALPHA), 1e-3, 50, xtol=1e-14, rtol=1e-15)
    ci = res.confidence_interval()
    rows = []
    for index, treatment in enumerate(treatments):
        statistic = float(res.statistic[index])
        pval = tail(side_and_bound(alternative, statistic)[1], shared, own, df, side)
        assert abs(pval - float(res.pvalue[index])) < RQMC_P_TOLERANCE, (pval, res.pvalue[index])
        diff = float(exact_mean(treatment) - exact_mean(control))
        se = res._std * math.sqrt(1 / len(treatment) + 1 / len(control))
        allowance = critical * se
        scipy_diff = float(res._mean_samples[index] - res._mean_control)
        scipy_critical = (float(ci.high[index]) - scipy_diff) / se if alternative != "greater" else (scipy_diff - float(ci.low[index])) / se
        assert abs(scipy_critical / critical - 1) < CRITICAL_TOLERANCE, (alternative, scipy_critical, critical)
        lower = None if alternative == "less" else diff - allowance
        upper = None if alternative == "greater" else diff + allowance
        rows.append([index + 2, diff, statistic, pval, lower, upper])
    return rows


def random_case(rng):
    k = rng.randint(1, 5)
    groups = [[round(rng.gauss(10 + rng.choice([0, 0.5, 1, 2]), 1 + rng.random()), 3) for _ in range(rng.randint(2, 12))] for _ in range(k + 1)]
    return groups


def main():
    rng = random.Random(SEED)
    fixed = [
        [[7.4, 8.1, 6.9, 7.7, 8.3], [8.9, 9.4, 8.1, 9.9, 9.0], [7.1, 7.9, 8.4, 7.3, 6.8], [10.2, 9.8, 11.1, 10.4, 9.6]],
        [[1, 2, 3], [2, 3, 4, 5]],
        [[2.5, 3.1, 2.8, 3.3], [4.0], [2.9, 3.6, 3.2]],
        [[4.2, 4.4, 4.1, 4.6, 4.3, 4.5], [4.8, 5.1], [3.9, 4.0, 4.1], [4.4, 4.9, 5.2, 4.7, 4.6, 5.0, 4.8]],
        [[0, 0.5], [14, 16] * 200, [0.2, 0.4, 0.3]],
    ]
    cases = []
    for groups in fixed + [random_case(rng) for _ in range(5)]:
        for alternative in ALTERNATIVES:
            cases.append({"groups": groups, "alternative": alternative, "rows": rows_of(groups, alternative)})
    OUT.write_text(json.dumps({"scipy": "1.18.1", "cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
