# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference answers for CONTROL.CHART and CAPABILITY, written from R qcc's formulas (qcc 2.7: qcc, ewma, cusum,
process.capability), which this reproduces in numpy since R is not part of the toolchain:

- xbar / R / S: the grand mean, sigma "UWAVE-R" (mean range over d2(n)) for X-bar with R, "UWAVE-SD" (mean
  standard deviation over c4(n)) for X-bar with S, limits centre +- 3 sigma / sqrt(n); R limits R-bar +- 3 R-bar d3/d2
  and S limits s-bar +- 3 s-bar sqrt(1 - c4^2) / c4, both floored at 0.
- individuals ("xbar.one"): sigma "MR", the mean moving range over d2(2); the MR chart is the R chart of the
  consecutive pairs.
- p, np, c, u: qcc's limits.p / limits.np / limits.c / limits.u, floored at 0 and, for p and np, capped at 1 and n.
- ewma: lambda 0.2, z0 the grand mean, limits 3 sigma / sqrt(n) sqrt(lambda / (2 - lambda) (1 - (1 - lambda)^(2i))).
- cusum: standardized means, se.shift 1 (slack 1/2), decision interval 5.
- capability: Cp, Cpl, Cpu, Cpk from the chart's sigma; Pp, Ppl, Ppu, Ppk from the sample standard deviation.

d2 and d3 are integrated here with scipy to double precision (qcc tabulates them to three decimals); they are also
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
    n = len(groups[0])
    if n == 1:
        return np.mean(moving([g[0] for g in groups])) / D2[2]
    return np.mean([max(g) - min(g) for g in groups]) / D2[n]


def measurement(groups, kind):
    n = len(groups[0])
    grand = float(np.mean(groups))
    means = [float(np.mean(g)) for g in groups]
    if kind == "xbar-s":
        sds = [float(np.std(g, ddof=1)) for g in groups]
        sbar = float(np.mean(sds))
        sigma = sbar / c4(n)
        disp = flat(sds, sbar, SIGMAS * sbar * math.sqrt(1 - c4(n) ** 2) / c4(n), 0)
        return flat(means, grand, SIGMAS * sigma / math.sqrt(n), -math.inf), disp
    sigma = sigma_r(groups)
    se = sigma / math.sqrt(n)
    if kind == "ewma":
        z, rows = grand, []
        for i, m in enumerate(means):
            z = LAMBDA * m + (1 - LAMBDA) * z
            half = SIGMAS * se * math.sqrt(LAMBDA / (2 - LAMBDA) * (1 - (1 - LAMBDA) ** (2 * (i + 1))))
            rows.append(row(i + 1, [z], grand, grand - half, grand + half))
        return rows, None
    if kind == "cusum":
        up, down, rows = 0.0, 0.0, []
        for i, m in enumerate(means):
            z = (m - grand) / se
            up, down = max(0.0, up + z - SLACK), max(0.0, down - z - SLACK)
            rows.append(row(i + 1, [up, -down], None, -INTERVAL, INTERVAL))
        return rows, None
    ranges = moving([g[0] for g in groups]) if n == 1 else [max(g) - min(g) for g in groups]
    size = max(n, 2)
    rbar = float(np.mean(ranges))
    disp = flat(ranges, rbar, SIGMAS * rbar * D3[size] / D2[size], 0, 2 if n == 1 else 1)
    return flat(means, grand, SIGMAS * sigma / math.sqrt(n), -math.inf), disp


def attribute(counts, sizes, kind):
    rate = sum(counts) / sum(sizes)
    rows = []
    for i, (x, n) in enumerate(zip(counts, sizes)):
        if kind == "np":
            stat, center, half, cap = x, n * rate, SIGMAS * math.sqrt(n * rate * (1 - rate)), n
        elif kind == "p":
            stat, center, half, cap = x / n, rate, SIGMAS * math.sqrt(rate * (1 - rate) / n), 1
        else:
            stat, center, half, cap = x / n, rate, SIGMAS * math.sqrt(rate / n), math.inf
        rows.append(row(i + 1, [stat], center, max(0, center - half), min(cap, center + half)))
    return rows


def capability(groups, lsl, usl):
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


def chart_cases(rng):
    cases = []
    for kind in ["i-mr", "xbar-r", "xbar-s", "ewma", "cusum"]:
        for _ in range(12):
            size = 1 if kind == "i-mr" else rng.choice([1, 2, 3, 5, 8] if kind in ("ewma", "cusum") else [2, 3, 4, 5, 7, 10])
            groups = measure(rng, rng.randint(3, 25), size)
            chart, disp = measurement(groups, kind)
            cases.append({"kind": "chart", "chart": kind, "values": groups, "sizes": None, "chart_rows": chart, "dispersion_rows": disp})
    for kind in ["p", "np", "c", "u"]:
        for _ in range(12):
            count = rng.randint(3, 25)
            fixed = rng.choice([20, 50, 100])
            sizes = [fixed] * count if kind in ("np", "c") or rng.random() < 0.4 else [rng.randint(20, 120) for _ in range(count)]
            sizes = [1] * count if kind == "c" else sizes
            counts = [rng.randint(0, max(1, n // 5)) if kind != "c" else rng.randint(0, 15) for n in sizes]
            spike = rng.randrange(count)
            counts[spike] = sizes[spike] // 2 if kind in ("p", "np") else counts[0] + 10
            written = None if kind == "c" else (sizes[0] if len(set(sizes)) == 1 else sizes)
            cases.append({"kind": "chart", "chart": kind, "values": [[c] for c in counts], "sizes": written, "chart_rows": attribute(counts, sizes, kind), "dispersion_rows": None})
    return cases


def capability_cases(rng):
    cases = []
    for _ in range(30):
        size = rng.choice([1, 2, 4, 5])
        groups = measure(rng, rng.randint(4, 20), size)
        values = [v for g in groups for v in g]
        lo, hi = min(values) - rng.random() * 3, max(values) + rng.random() * 3
        lsl, usl = round(lo, 2), round(hi, 2)
        side = rng.random()
        lsl, usl = (None, usl) if side < 0.15 else ((lsl, None) if side < 0.3 else (lsl, usl))
        cases.append({"kind": "capability", "values": groups, "lsl": lsl, "usl": usl, "answer": capability(groups, lsl, usl)})
    return cases


def main():
    rng = random.Random(SEED)
    cases = chart_cases(rng) + capability_cases(rng)
    constants = {"d2": [D2[n] for n in range(2, LARGEST + 1)], "d3": [D3[n] for n in range(2, LARGEST + 1)]}
    OUT.write_text(json.dumps({"constants": constants, "cases": cases}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
