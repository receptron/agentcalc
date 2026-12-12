# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy==2.5.2", "pandas==3.1.2", "scipy==1.18.1", "quantstats==0.0.86", "empyrical-reloaded==0.7.3"]
# ///
"""The risk metrics against their pandas / numpy / scipy definitions: writes
tests/engine/fixtures/risk-metrics-reference.json.

Run: uv run tests/tools/generate_risk_metrics_reference.py

Each function is defined as a formula (#1668), computed here over generated return and price series:
  MAXDRAWDOWN  (x / x.cummax() - 1).min()
  CAGR         (x[-1] / x[0]) ** (periods / (n - 1)) - 1
  VOLATILITY   r.std(ddof=1) * sqrt(periods)
  SHARPE       mean(r - rf) / std(r - rf, ddof=1) * sqrt(periods)
  SORTINO      mean(r - t) / sqrt(mean(min(r - t, 0) ** 2)) * sqrt(periods)
  VAR.HIST     np.quantile(r, 1 - confidence, method="linear")
  VAR.PARAM    norm.ppf(1 - confidence, r.mean(), r.std(ddof=1))
  CVAR         historical: r[r <= VAR.HIST].mean(); parametric: mu - sigma * pdf(ppf(a)) / a, a = 1 - confidence
  CAPM.BETA    cov(r, b, ddof=1) / var(b, ddof=1)

quantstats 0.0.86 and empyrical-reloaded 0.7.3 are cross-checks only: where their convention is the
same, the script asserts they agree; where it is not, the difference is a convention, stated here:
  - quantstats' cvar averages the returns strictly below the PARAMETRIC VaR; empyrical's
    conditional_value_at_risk averages the lowest floor((n - 1) * a) + 1 returns, the same as the
    historical CVAR here unless the return at that rank is repeated past it.
  - quantstats takes rf as a yearly rate and converts it; the cross-check runs it with rf = 0.
  - empyrical's cagr reads returns, n of them for the n + 1 prices CAGR reads.
"""

import json
import math
from pathlib import Path

import empyrical
import numpy as np
import pandas as pd
import quantstats as qs
from scipy.stats import norm

SEED = 1668
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "risk-metrics-reference.json"
LENGTHS = [2, 3, 4, 5, 8, 13, 30, 61, 120, 252]
CONFIDENCES = [0.5, 0.9, 0.95, 0.975, 0.99]
PERIODS = [1, 12, 52, 252]
CROSS_TOLERANCE = 1e-10


def draw_returns(rng, n):
    kind = rng.integers(3)
    if kind == 0:
        values = rng.normal(0.0005, 0.012, n)
    elif kind == 1:
        values = 0.01 * rng.standard_t(3, n)
    else:
        values = rng.uniform(-0.03, 0.035, n)
    digits = 3 if rng.random() < 0.3 else 6  # three digits repeat returns, so ties are covered
    return np.round(values, digits)


def prices_of(rng, returns):
    start = float(rng.choice([1.0, 25.0, 100.0, 3150.5]))
    return np.round(start * np.cumprod(np.concatenate([[1.0], 1.0 + returns])), 6)


def case(function, series, args, expected, benchmark=None):
    entry = {"function": function, "series": [float(v) for v in series], "args": args, "expected": expected}
    if benchmark is not None:
        entry["benchmark"] = [float(v) for v in benchmark]
    return entry


def number(value):
    return float(value) if math.isfinite(value) else "#DIV/0!"


def returns_cases(rng, r):
    s = pd.Series(r)
    n = len(r)
    periods = int(rng.choice(PERIODS))
    confidence = float(rng.choice(CONFIDENCES))
    rf = float(rng.choice([0.0, 0.0001, 0.002]))
    target = float(rng.choice([0.0, 0.001, -0.002]))
    cases = []
    if n >= 2:
        cases.append(case("VOLATILITY", r, [periods], float(s.std(ddof=1) * math.sqrt(periods))))
        over = s - rf
        cases.append(case("SHARPE", r, [rf, periods], number(over.mean() / over.std(ddof=1) * math.sqrt(periods))))
        cases.append(case("VAR.PARAM", r, [confidence], number(norm.ppf(1 - confidence, s.mean(), s.std(ddof=1)))))
        a = 1 - confidence
        param = s.mean() - s.std(ddof=1) * norm.pdf(norm.ppf(a)) / a
        # scipy.stats.norm with scale 0 is nan, so a series without spread has no normal fit, here as in VAR.PARAM.
        cases.append(case("CVAR", r, [confidence, "parametric"], number(param) if s.std(ddof=1) > 0 else "#DIV/0!"))
    below = s - target
    downside = math.sqrt(float((np.minimum(below, 0) ** 2).mean()))
    if downside > 0:
        cases.append(case("SORTINO", r, [target, periods], float(below.mean() / downside * math.sqrt(periods))))
    var = float(np.quantile(r, 1 - confidence, method="linear"))
    cases.append(case("VAR.HIST", r, [confidence], var))
    cases.append(case("CVAR", r, [confidence], float(s[s <= var].mean())))
    return cases


def price_cases(rng, r):
    x = pd.Series(prices_of(rng, r))
    periods = int(rng.choice(PERIODS))
    growth = (x.iloc[-1] / x.iloc[0]) ** (periods / (len(x) - 1)) - 1
    return [
        case("MAXDRAWDOWN", x, [], float((x / x.cummax() - 1).min())),
        case("CAGR", x, [periods], float(growth)),
    ]


def beta_case(rng, n):
    b = np.round(rng.normal(0.0004, 0.01, n), 6)
    r = np.round(0.0002 + rng.uniform(-0.5, 2.0) * b + rng.normal(0, 0.006, n), 6)
    expected = np.cov(r, b, ddof=1)[0, 1] / np.var(b, ddof=1)
    return case("CAPM.BETA", r, [], float(expected), benchmark=b)


def close(a, b):
    return abs(a - b) <= CROSS_TOLERANCE * max(1.0, abs(b))


def cross_check(rng):
    """Assert quantstats and empyrical agree where their convention is the same as the definitions."""
    for n in [30, 120, 252]:
        r = draw_returns(rng, n)
        s = pd.Series(r, index=pd.date_range("2020-01-01", periods=n, freq="D"))
        over = s.std(ddof=1)
        assert close(qs.stats.sharpe(s, periods=252), s.mean() / over * math.sqrt(252))
        assert close(empyrical.sharpe_ratio(r), s.mean() / over * math.sqrt(252))
        downside = math.sqrt(float((np.minimum(r, 0) ** 2).mean()))
        assert close(qs.stats.sortino(s, periods=252), s.mean() / downside * math.sqrt(252))
        assert close(empyrical.sortino_ratio(r), s.mean() / downside * math.sqrt(252))
        assert close(qs.stats.volatility(s, periods=252), over * math.sqrt(252))
        assert close(empyrical.annual_volatility(r), over * math.sqrt(252))
        assert close(qs.stats.value_at_risk(s, confidence=0.95), norm.ppf(0.05, s.mean(), over))
        assert close(empyrical.value_at_risk(r, cutoff=0.05), np.quantile(r, 0.05, method="linear"))
        prices = 100 * np.cumprod(np.concatenate([[1.0], 1 + r]))
        assert close(empyrical.max_drawdown(r), (pd.Series(prices) / pd.Series(prices).cummax() - 1).min())
        assert close(empyrical.cagr(r, annualization=252), (prices[-1] / prices[0]) ** (252 / n) - 1)
        b = rng.normal(0, 0.01, n)
        assert close(empyrical.beta(r, b), np.cov(r, b, ddof=1)[0, 1] / np.var(b, ddof=1))


def main():
    rng = np.random.default_rng(SEED)
    cases = []
    for n in LENGTHS:
        for _ in range(4):
            r = draw_returns(rng, n)
            cases += returns_cases(rng, r)
            cases += price_cases(rng, r)
        cases.append(beta_case(rng, max(n, 2)))
    cross_check(rng)
    OUT.write_text(json.dumps({"numpy": "2.5.2", "pandas": "3.1.2", "scipy": "1.18.1", "seed": SEED, "cases": cases}) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}; quantstats and empyrical agree where their convention is the same")


if __name__ == "__main__":
    main()
