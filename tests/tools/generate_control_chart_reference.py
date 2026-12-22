# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference answers for CONTROL.CHART and CAPABILITY, written from R qcc's formulas (qcc 2.7: qcc, ewma, cusum,
process.capability), which this reproduces in numpy since R is not part of the toolchain:

- xbar / R / S: the grand mean, sigma "UWAVE-R" (mean range over d2(n)) up to 25 values per subgroup and "RMSDF"
  (pooled deviation over c4(degrees + 1)) above, for X-bar with R, EWMA, CUSUM and capability; "UWAVE-SD" (mean
  standard deviation over c4(n)) for X-bar with S, limits centre +- 3 sigma / sqrt(n); R limits R-bar +- 3 R-bar d3/d2
  and S limits s-bar +- 3 s-bar sqrt(1 - c4^2) / c4, both floored at 0.
- individuals ("xbar.one"): sigma "MR", the mean moving range over d2(2); the MR chart is the R chart of the
  consecutive pairs.
- p, np, c, u: qcc's limits.p / limits.np / limits.c / limits.u, floored at 0 and, for p and np, capped at 1 and n.
- ewma: lambda 0.2, z0 the grand mean, limits 3 sigma / sqrt(n) sqrt(lambda / (2 - lambda) (1 - (1 - lambda)^(2i))).
- cusum: standardized means, se.shift 1 (slack 1/2), decision interval 5.
- capability: Cp, Cpl, Cpu, Cpk from the chart's sigma; Pp, Ppl, Ppu, Ppk from the sample standard deviation.

d2 and d3 are integrated here with scipy to double precision (qcc tabulates d2 to three decimals up to 25 and d3 to
seven up to 50; the R chart past 25 and np over equal sizes only are the engine's choices); they are also
written to the fixture, which the test holds the engine's table to.
Writes tests/engine/fixtures/control-chart-reference.json, which tests/engine/test_controlChartReference.ts
compares the engine against.
Regenerate with:  uv run tests/tools/generate_control_chart_reference.py && yarn format
"""

import json
import math
import random
from pathlib import Path

import numpy as np
from scipy import integrate
from scipy.special import gammaln, ndtr

SEED = 20261222
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "control-chart-reference.json"
LARGEST = 50
REACH = 12.0
SIGMAS = 3
LAMBDA = 0.2
SLACK = 0.5
INTERVAL = 5
POOLED_FROM = 25


def d2(n):
    return integrate.quad(lambda x: 1 - ndtr(x) ** n - (1 - ndtr(x)) ** n, -REACH, REACH, epsabs=1e-14, epsrel=1e-14, limit=500)[0]


def d3(n):
    inner = lambda y, x: 1 - ndtr(y) ** n - (1 - ndtr(x)) ** n + (ndtr(y) - ndtr(x)) ** n
    second = 2 * integrate.dblquad(inner, -REACH, REACH, lambda x: x, lambda x: REACH, epsabs=1e-13, epsrel=1e-13)[0]
    return math.sqrt(second - d2(n) ** 2)


D2 = {n: d2(n) for n in range(2, LARGEST + 1)}
D3 = {n: d3(n) for n in range(2, LARGEST + 1)}


def c4(n):
    return math.sqrt(2 / (n - 1)) * math.exp(gammaln(n / 2) - gammaln((n - 1) / 2))


def row(point, stats, center, lcl, ucl):
    out = any(s < lcl or s > ucl for s in stats)
    return [point, *stats, *([] if center is None else [center]), lcl, ucl, out]


def flat(stats, center, half, floor, first=1):
    return [row(first + i, [s], center, max(floor, center - half), center + half) for i, s in enumerate(stats)]


def moving(values):
    return [abs(b - a) for a, b in zip(values, values[1:])]


def sigma_r(groups):
    """qcc's default sigma for an X-bar object: MR, UWAVE-R up to 25 values per subgroup, RMSDF above."""
    n = len(groups[0])
    if n == 1:
        return np.mean(moving([g[0] for g in groups])) / D2[2]
    if n <= POOLED_FROM:
        return np.mean([max(g) - min(g) for g in groups]) / D2[n]
    degrees = len(groups) * (n - 1)
    pooled = math.sqrt(sum((n - 1) * np.var(g, ddof=1) for g in groups) / degrees)
    return pooled / c4(degrees + 1)


def xbar_s(groups):
    n = len(groups[0])
    sds = [float(np.std(g, ddof=1)) for g in groups]
    sbar = float(np.mean(sds))
    disp = flat(sds, sbar, SIGMAS * sbar * math.sqrt(1 - c4(n) ** 2) / c4(n), 0)
    return flat([float(np.mean(g)) for g in groups], float(np.mean(groups)), SIGMAS * sbar / c4(n) / math.sqrt(n), -math.inf), disp


def ewma(groups, grand, se):
    z, rows = grand, []
    for i, g in enumerate(groups):
        z = LAMBDA * float(np.mean(g)) + (1 - LAMBDA) * z
        half = SIGMAS * se * math.sqrt(LAMBDA / (2 - LAMBDA) * (1 - (1 - LAMBDA) ** (2 * (i + 1))))
        rows.append(row(i + 1, [z], grand, grand - half, grand + half))
    return rows


def cusum(groups, grand, se):
    up, down, rows = 0.0, 0.0, []
    for i, g in enumerate(groups):
        z = (float(np.mean(g)) - grand) / se
        up, down = max(0.0, up + z - SLACK), max(0.0, down - z - SLACK)
        rows.append(row(i + 1, [up, -down], None, -INTERVAL, INTERVAL))
    return rows


def measurement(groups, kind):
    if kind == "xbar-s":
        return xbar_s(groups)
    n = len(groups[0])
    grand, se = float(np.mean(groups)), sigma_r(groups) / math.sqrt(n)
    if kind in ("ewma", "cusum"):
        return (ewma if kind == "ewma" else cusum)(groups, grand, se), None
    ranges = moving([g[0] for g in groups]) if n == 1 else [max(g) - min(g) for g in groups]
    size, rbar = max(n, 2), float(np.mean(ranges))
    disp = flat(ranges, rbar, SIGMAS * rbar * D3[size] / D2[size], 0, 2 if n == 1 else 1)
    return flat([float(np.mean(g)) for g in groups], grand, SIGMAS * se, -math.inf), disp


def attribute(counts, sizes, kind):
    """qcc's limits.np / limits.c taken in counts, n times the total count over the total size, then over n for p and u."""
    rate = sum(counts) / sum(sizes)
    rows = []
    for i, (x, n) in enumerate(zip(counts, sizes)):
        expected = n * sum(counts) / sum(sizes)
        half = SIGMAS * math.sqrt(expected * (1 - rate) if kind in ("p", "np") else expected)
        per = 1 if kind in ("np", "c") else n
        cap = n / per if kind in ("p", "np") else math.inf
        center = expected if kind == "np" else rate
        rows.append(row(i + 1, [x / per], center, max(0, (expected - half) / per), min(cap, (expected + half) / per)))
    return rows


def capability(groups, lsl, usl):
    """process.capability's indices; a one-sided Cpk (and Ppk) is the side given, as Minitab, where qcc answers NA."""
    values = [v for g in groups for v in g]
    mean = float(np.mean(values))
    within, overall = float(sigma_r(groups)), float(np.std(values, ddof=1))

    def indices(s):
        lower = None if lsl is None else (mean - lsl) / (3 * s)
        upper = None if usl is None else (usl - mean) / (3 * s)
        both = None if lsl is None or usl is None else (usl - lsl) / (6 * s)
        return [both, lower, upper, min(v for v in (lower, upper) if v is not None)]

    return [*indices(within), *indices(overall), mean, within, overall]


def measure(rng, count, size):
    centre, spread = rng.choice([10, 50, 0.5]), rng.choice([1, 2, 0.1])
    data = [[round(rng.gauss(centre, spread), 2) for _ in range(size)] for _ in range(count)]
    if rng.random() < 0.5:
        data[rng.randrange(count)] = [round(v + 4 * spread, 2) for v in data[0]]
    return data


MEASUREMENT_SIZES = {"i-mr": [1], "xbar-r": [2, 3, 4, 5, 7, 10, 25, 26, 40, 50], "xbar-s": [2, 3, 5, 10, 30], "ewma": [1, 2, 5, 25, 26], "cusum": [1, 2, 5, 25, 30]}


def measurement_cases(rng):
    cases = []
    for kind, sizes in MEASUREMENT_SIZES.items():
        for _ in range(14):
            groups = measure(rng, rng.randint(3, 25), rng.choice(sizes))
            chart, disp = measurement(groups, kind)
            cases.append({"kind": "chart", "chart": kind, "values": groups, "sizes": None, "chart_rows": chart, "dispersion_rows": disp})
    return cases


def attribute_case(rng, kind):
    count = rng.randint(3, 25)
    fixed = rng.choice([20, 50, 100])
    sizes = [fixed] * count if kind in ("np", "c") or rng.random() < 0.4 else [rng.randint(20, 120) for _ in range(count)]
    sizes = [1] * count if kind == "c" else sizes
    counts = [rng.randint(0, max(1, n // 5)) if kind != "c" else rng.randint(0, 15) for n in sizes]
    spike = rng.randrange(count)
    counts[spike] = sizes[spike] if kind in ("p", "np") and rng.random() < 0.3 else (sizes[spike] // 2 if kind in ("p", "np") else counts[0] + 10)
    written = None if kind == "c" else (sizes[0] if len(set(sizes)) == 1 else sizes)
    return {"kind": "chart", "chart": kind, "values": [[c] for c in counts], "sizes": written, "chart_rows": attribute(counts, sizes, kind), "dispersion_rows": None}


def capability_case(rng):
    size = rng.choice([1, 2, 4, 5, 26])
    groups = measure(rng, rng.randint(4, 20), size)
    values = [v for g in groups for v in g]
    lsl, usl = round(min(values) - rng.random() * 3, 2), round(max(values) + rng.random() * 3, 2)
    side = rng.random()
    lsl, usl = (None, usl) if side < 0.15 else ((lsl, None) if side < 0.3 else (lsl, usl))
    as_series = size > 1 and rng.random() < 0.5
    written = [[v] for v in values] if as_series else groups
    return {"kind": "capability", "values": written, "subgroup": size if as_series else None, "lsl": lsl, "usl": usl, "answer": capability(groups, lsl, usl)}


def main():
    rng = random.Random(SEED)
    cases = measurement_cases(rng) + [attribute_case(rng, kind) for kind in ["p", "np", "c", "u"] for _ in range(12)] + [capability_case(rng) for _ in range(40)]
    constants = {"d2": [D2[n] for n in range(2, LARGEST + 1)], "d3": [D3[n] for n in range(2, LARGEST + 1)]}
    OUT.write_text(json.dumps({"constants": constants, "cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
