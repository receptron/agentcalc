# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference log-likelihoods for the Poisson family at counts that are whole or fractions below 1.

Writes tests/engine/fixtures/poisson-log-term-reference.json, which tests/engine/test_poissonLogTerm.ts compares
against. Each term case is a count y and a double mean mu, and the expected value is statsmodels' loglike_obs,
  y ln mu - mu - ln G(1 + y),
at 400 digits from those doubles, rounded once. Each fit case is a table of (y, x) rows fitted with a constant under
the log or identity link; its maximum-likelihood coefficients are found by Newton's method at 400 digits, and the
expected Log-Likelihood, the constant-only model's (which bounds the pseudo R-squared's cancellation) and the Cox-Snell pseudo R-squared 1 - e^(2 (llnull - llf) / n)
are taken there. 400 digits keep 1 + y apart from 1 for counts down to the smallest double, where 80 would round
ln G(1 + y) to 0.
Regenerate with:  uv run tests/tools/generate_poisson_log_term_reference.py  (then `yarn format` for the committed layout)
"""

import json
import random
from pathlib import Path

import mpmath as mp

mp.mp.dps = 400
SEED = 882
CASES = 300
NEWTON_STEPS = 200
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "poisson-log-term-reference.json"
SMALLEST = 5e-324
# Fractions near 0, where the saddle point's Stirling remainder cancels to the term's size (#882), subnormal counts,
# fractions near 1, and whole counts beside them, at means far below, near and far above each count.
FIXED = [
    (7e-144, 5.877872066917717e-144),
    (1e-300, 1e-300),
    (1e-20, 1e-20),
    (1e-20, 3.0),
    (0.25, 0.25),
    (0.5, 1e-300),
    (0.999, 1.0),
    (10 * SMALLEST, 2.2250738585072014e-308),
    (23 * SMALLEST, 1.0),
    (1.0, 1.0),
    (3.0, 2.5),
    (1e14, 1.1e14),
]
# The tables: #882's, whose answered log-likelihood was 0; one row's fitted mean below the normal doubles, read from its
# η; the same counts under the identity link; and counts of every size beside one far below 1.
FITS = [
    {"link": "log", "rows": [[7e-144, 0.69], [2e-144, 2.08], [3e-144, 1]]},
    {"link": "log", "rows": [[1e-300, 0], [2e-300, 0], [3e-310, 1]]},
    {"link": "identity", "rows": [[7e-144, 1], [2e-144, 2], [3e-144, 3]]},
    {"link": "log", "rows": [[0.3, 1], [1e-20, 2], [0.7, 3], [2, 4]]},
]


def log_term(y, mu):
    n, m = mp.mpf(y), mp.mpf(mu)
    return n * mp.log(m) - m - mp.loggamma(1 + n)


def drawn(rng):
    y = rng.random() if rng.random() < 0.3 else 10 ** rng.uniform(-323, -1)
    if rng.random() < 0.1:
        y = float(rng.randint(1, 50))
    mu = max(1e-300, y * (1 + (rng.random() - 0.5) * 10 ** -rng.uniform(0, 8))) if rng.random() < 0.5 else 10 ** rng.uniform(-300, 6)
    return y, mu


def means(link, beta, rows):
    etas = [beta[0] + beta[1] * mp.mpf(x) for _, x in rows]
    return [mp.exp(eta) for eta in etas] if link == "log" else etas


def newton_step(link, beta, rows):
    score, info = mp.matrix(2, 1), mp.matrix(2, 2)
    for (y, x), mu in zip(rows, means(link, beta, rows)):
        design = [1, mp.mpf(x)]
        # log: Σ (y − μ)·x and Σ μ·x·xᵀ; identity: Σ (y − μ)/μ·x and Σ y/μ²·x·xᵀ.
        gain, weight = ((mp.mpf(y) - mu), mu) if link == "log" else ((mp.mpf(y) - mu) / mu, mp.mpf(y) / mu**2)
        for i in range(2):
            score[i] += gain * design[i]
            for j in range(2):
                info[i, j] += weight * design[i] * design[j]
    return beta + mp.lu_solve(info, score)


def start(link, rows):
    ys = [mp.mpf(y) for y, _ in rows]
    average = sum(ys) / len(ys)
    return mp.matrix([mp.log(average) if link == "log" else average, 0])


def fitted(case):
    link, rows = case["link"], case["rows"]
    beta = start(link, rows)
    for _ in range(NEWTON_STEPS):
        beta = newton_step(link, beta, rows)
    count = len(rows)
    average = sum(mp.mpf(y) for y, _ in rows) / count
    llf = sum(log_term(y, mu) for (y, _), mu in zip(rows, means(link, beta, rows)))
    llnull = sum(log_term(y, average) for y, _ in rows)
    pseudo = -mp.expm1(2 * (llnull - llf) / count)
    return {**case, "coefficients": [float(b) for b in beta], "logLikelihood": float(llf), "nullLogLikelihood": float(llnull), "pseudoRSquared": float(pseudo)}


rng = random.Random(SEED)
cases = FIXED + [drawn(rng) for _ in range(CASES)]
entries = [{"y": y, "mean": mu, "logLikelihood": float(log_term(y, mu))} for y, mu in cases]
fits = [fitted(case) for case in FITS]
OUT.write_text(json.dumps({"mpmath": mp.__version__, "seed": SEED, "cases": entries, "fits": fits}, indent=1) + "\n")
print(f"{len(cases)} cases, {len(fits)} fits -> {OUT}")
