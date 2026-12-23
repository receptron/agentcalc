# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference answers for BLANDALTMAN, DEMING and PASSING.BABLOK over paired measurements drawn from a fixed seed.
R is not installed, so R's packages are reproduced from their published formulas:

- BLANDALTMAN: BlandAltmanLeh's bland.altman.stats written out: bias = mean(a - b), limits bias -/+ 1.96 sd, the
  bias's interval bias + t * sd / sqrt(n) and each limit's limit + t * sd * sqrt(3 / n), t = scipy's t.ppf at
  (1 -/+ ci) / 2 with n - 1 degrees of freedom.
- DEMING: the closed form for error variance ratio delta = var(y errors) / var(x errors); both coefficients are
  checked here against scipy.odr's fit with sx = 1, sy = sqrt(delta), started from the ordinary least-squares line
  rather than this answer, to 1e-6 (odr stops at its own tolerance) with odr's convergence asserted; jackknife
  standard errors over the leave-one-out fits.
- PASSING.BABLOK: Passing and Bablok (1983) as the paper defines it (R mcr's defaults use angles and bootstrap): pairwise slopes without 0/0 and
  -1 (a vertical pair +/-inf), the median shifted by the count below -1, C = z * sqrt(n(n-1)(2n+5)/18) with
  M1 = round((N - C) / 2) (Python's round, half to even, as R's), intercept the median of y - b x.

Writes tests/engine/fixtures/method-comparison-reference.json, which tests/engine/test_methodComparisonReference.ts
compares the engine against.
Regenerate with:  uv run tests/tools/generate_method_comparison_reference.py && yarn format
"""

import json
import math
from fractions import Fraction
from pathlib import Path

import numpy as np
from scipy import odr, stats

SEED = 399
CASES = 30
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "method-comparison-reference.json"
LIMIT_SDS = 1.96


def bland_altman(a, b, ci):
    d = a - b
    n, bias, sd = len(d), d.mean(), d.std(ddof=1)
    t1, t2 = stats.t.ppf((1 - ci) / 2, n - 1), stats.t.ppf((1 + ci) / 2, n - 1)
    limit_se = math.sqrt(sd * sd * 3 / n)
    rows = []
    for estimate, se in [(bias, sd / math.sqrt(n)), (bias - LIMIT_SDS * sd, limit_se), (bias + LIMIT_SDS * sd, limit_se)]:
        rows.append([float(estimate), float(estimate + t1 * se), float(estimate + t2 * se)])
    return rows


def deming_line(x, y, delta):
    mx, my = x.mean(), y.mean()
    sxx, syy, sxy = ((x - mx) ** 2).sum(), ((y - my) ** 2).sum(), ((x - mx) * (y - my)).sum()
    spread = syy - delta * sxx
    slope = (spread + math.sqrt(spread * spread + 4 * delta * sxy * sxy)) / (2 * sxy)
    return my - slope * mx, slope


def mx_of(x):
    return float(np.abs(x).mean())


def deming(x, y, delta):
    intercept, slope = deming_line(x, y, delta)
    start = np.polyfit(x, y, 1)
    fit = odr.ODR(odr.RealData(x, y, sx=1.0, sy=math.sqrt(delta)), odr.unilinear, beta0=list(start),
                  maxit=500, sstol=1e-15, partol=1e-15).run()
    assert 1 <= fit.info <= 3, fit.stopreason
    assert abs(fit.beta[0] - slope) <= 1e-6 * max(1, abs(slope)), (fit.beta, slope)
    assert abs(fit.beta[1] - intercept) <= 1e-6 * max(1, abs(intercept), abs(slope * mx_of(x))), (fit.beta, intercept)
    n = len(x)
    fits = np.array([deming_line(np.delete(x, i), np.delete(y, i), delta) for i in range(n)])
    se = np.sqrt((n - 1) / n * ((fits - fits.mean(axis=0)) ** 2).sum(axis=0))
    return [[float(intercept), float(se[0])], [float(slope), float(se[1])]]


def exact_median(values):
    """The median of exact residuals, rounded once (so no product rounds before y comes off)."""
    ordered, middle = sorted(values), len(values) // 2
    return float(ordered[middle] if len(ordered) % 2 else (ordered[middle - 1] + ordered[middle]) / 2)


def passing_bablok(x, y, ci):
    n, slopes, below = len(x), [], 0
    for i in range(n):
        for j in range(i + 1, n):
            dx, dy = x[j] - x[i], y[j] - y[i]
            if dx == 0:
                if dy != 0:
                    slopes.append(math.copysign(math.inf, dy))
                    below += dy < 0
                continue
            s = dy / dx
            # A slope that rounds to -1 is left out only when exactly -1, and counts below -1 by its exact side.
            exact = (Fraction(y[j]) - Fraction(y[i])) / (Fraction(x[j]) - Fraction(x[i]))
            if exact != -1:
                slopes.append(s)
                below += exact < -1
    slopes.sort()
    count, shift = len(slopes), below
    at = lambda k: slopes[k - 1] if 1 <= k <= count else math.nan
    middle = at((count + 1) // 2 + shift) if count % 2 else (at(count // 2 + shift) + at(count // 2 + shift + 1)) / 2
    c = stats.norm.ppf((1 + ci) / 2) * math.sqrt(n * (n - 1) * (2 * n + 5) / 18)
    m1 = round((count - c) / 2)
    low, high = at(m1 + shift), at(count - m1 + 1 + shift)
    intercept = lambda b: exact_median([Fraction(yi) - Fraction(b) * Fraction(xi) for xi, yi in zip(x, y)]) if math.isfinite(b) else math.nan
    at_low, at_high = intercept(low), intercept(high)
    # median(y - b x) falls with b when every x >= 0 and rises when every x <= 0; with mixed signs order both or drop both.
    if (x >= 0).all():
        bounds = [at_high, at_low]
    elif (x <= 0).all():
        bounds = [at_low, at_high]
    elif math.isnan(at_low) or math.isnan(at_high):
        bounds = [math.nan, math.nan]
    else:
        bounds = sorted([at_low, at_high])
    return [[intercept(middle), *bounds], [float(middle), float(low), float(high)]]


def case(rng):
    n = int(rng.integers(8, 60))
    truth = rng.uniform(1, 100, n)
    x = np.round(truth + rng.normal(0, 2, n), int(rng.integers(1, 4)))
    y = np.round(rng.uniform(-3, 3) + rng.uniform(0.8, 1.25) * truth + rng.normal(0, 2, n), int(rng.integers(1, 4)))
    ci, delta = float(rng.choice([0.9, 0.95, 0.99])), float(rng.choice([0.5, 1, 2, 4]))
    return {"x": x.tolist(), "y": y.tolist(), "ci": ci, "ratio": delta, "bland_altman": bland_altman(x, y, ci),
            "deming": deming(x, y, delta), "passing_bablok": passing_bablok(x, y, ci)}


def main():
    rng = np.random.default_rng(SEED)
    OUT.write_text(json.dumps({"cases": [case(rng) for _ in range(CASES)]}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
