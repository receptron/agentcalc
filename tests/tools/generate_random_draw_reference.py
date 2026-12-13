# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2"]
# ///
"""Reference answers for RANDOM.DRAW, SOBOL, HALTON and LHS.

draws: numpy 2.5.2's np.random.RandomState(seed) drawing n values of each family, as simulate draws them
(gamma: rs.gamma(a, scale) + loc; weibull: rs.weibull(c) * scale + loc; expon: rs.exponential(scale) + loc;
beta: loc + scale * rs.beta(a, b); pert: low + (high - low) * rs.beta(1 + 4 (mode - low) / (high - low),
1 + 4 (high - mode) / (high - low))).
sobol: scipy 1.18.1's qmc.Sobol(d, scramble=False).random(n), and its direction numbers (_sv) for every
supported dimension. halton: qmc.Halton(d, scramble=False).random(n).
lhs: the recipe LHS states, on RandomState(seed): jitter = rs.random_sample((n, d)), then rs.permutation(n)
for each dimension in turn; point i in dimension j is (permutation_j[i] + jitter[i, j]) / n.

Run it on an x86-64 Python: scipy's arm64 wheels fuse van der Corput's multiply-add into one rounding, so
some Halton points differ there in the last bit from x86-64's (and from the engine, which rounds twice).

Writes tests/engine/fixtures/random-draw-reference.json.
Regenerate with:  uv run --python cpython-3.13-macos-x86_64-none tests/tools/generate_random_draw_reference.py && yarn format
(or any x86-64 interpreter in place of that one)
"""

import json
from pathlib import Path

import numpy as np
from scipy.stats import qmc

SOBOL_DIMENSIONS = 64
N = 40
SEEDS = [0, 1, 42, 123456789, 4294967295]
FAMILIES = {
    "normal": ([[0, 1], [3.5, 0.25], [-2, 0]], lambda rs, p: rs.normal(p[0], p[1], N)),
    "uniform": ([[0, 1], [-3, 7.5], [2, 2]], lambda rs, p: rs.uniform(p[0], p[1], N)),
    "triangular": ([[0, 0.3, 1], [-2, -2, 5], [1, 4, 4]], lambda rs, p: rs.triangular(p[0], p[1], p[2], N)),
    "lognormal": ([[0, 1], [1.5, 0.3]], lambda rs, p: rs.lognormal(p[0], p[1], N)),
    "gamma": ([[2, 3], [0.4, 1.5, -1], [7.5, 0.2, 10]], lambda rs, p: rs.gamma(p[0], p[1], N) + (p[2] if len(p) > 2 else 0)),
    "weibull": ([[1.5, 2], [0.6, 1, 3]], lambda rs, p: rs.weibull(p[0], N) * p[1] + (p[2] if len(p) > 2 else 0)),
    "expon": ([[2], [0.5, -4]], lambda rs, p: rs.exponential(p[0], N) + (p[1] if len(p) > 1 else 0)),
    "beta": ([[2, 5], [0.5, 0.5, 1], [3, 1.2, -2, 4]], lambda rs, p: (p[2] if len(p) > 2 else 0) + (p[3] if len(p) > 3 else 1) * rs.beta(p[0], p[1], N)),
    "pert": ([[0, 2, 10], [5, 5, 6]], lambda rs, p: p[0] + (p[2] - p[0]) * rs.beta(1 + 4 * (p[1] - p[0]) / (p[2] - p[0]), 1 + 4 * (p[2] - p[1]) / (p[2] - p[0]), N)),
}


def lhs(d, n, seed):
    rs = np.random.RandomState(seed)
    jitter = rs.random_sample((n, d))
    orders = [rs.permutation(n) for _ in range(d)]
    return [[(orders[j][i] + jitter[i, j]) / n for j in range(d)] for i in range(n)]


draws = [
    {"family": family, "params": params, "seed": seed, "draws": [float(x) for x in draw(np.random.RandomState(seed), params)]}
    for family, (tuples, draw) in FAMILIES.items()
    for params in tuples
    for seed in SEEDS[:3]
] + [{"family": "gamma", "params": [2, 3], "seed": seed, "draws": [float(x) for x in np.random.RandomState(seed).gamma(2, 3, N)]} for seed in SEEDS[3:]]
fixture = {
    "n": N,
    "draws": draws,
    "sobol_directions": qmc.Sobol(SOBOL_DIMENSIONS, scramble=False)._sv.astype(float).tolist(),
    "sobol": [{"d": d, "n": n, "points": qmc.Sobol(d, scramble=False).random(n).tolist()} for d, n in [(1, 256), (2, 7), (2, 256), (3, 64), (10, 64), (64, 1), (64, 33)]],
    "halton": [{"d": d, "n": n, "points": qmc.Halton(d, scramble=False).random(n).tolist()} for d in [1, 2, 5, 20] for n in [1, 10, 100]],
    "lhs": [{"d": d, "n": n, "seed": seed, "points": lhs(d, n, seed)} for d, n in [(1, 5), (3, 20), (6, 50)] for seed in SEEDS[:3]],
}
out = Path(__file__).resolve().parents[1] / "engine/fixtures/random-draw-reference.json"
out.write_text(json.dumps(fixture))
print(f"{len(draws)} draws, {len(fixture['sobol'])} sobol, {len(fixture['halton'])} halton, {len(fixture['lhs'])} lhs -> {out}")
