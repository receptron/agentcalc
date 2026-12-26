# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""Reference log-likelihoods for GLM's negative binomial family, one observation at a time.

Writes tests/engine/fixtures/nb-log-term-reference.json, which tests/engine/test_nbLogTerm.ts compares the family's
logLikelihood against. Each case is a double alpha, a whole count y and a double mean mu, and the expected value is
  y ln(alpha mu / (1 + alpha mu)) - ln(1 + alpha mu) / alpha + ln G(y + 1/alpha) - ln G(y + 1) - ln G(1/alpha)
at 400 digits from those doubles, rounded once. Counts reach 1e16 and past, where the ln G terms cancel in doubles.
Regenerate with:  uv run tests/tools/generate_nb_log_term_reference.py  (then `yarn format` for the committed layout)
"""

import json
import random
from pathlib import Path

import mpmath as mp

mp.mp.dps = 400
SEED = 674
CASES = 300
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "nb-log-term-reference.json"
# Counts near 1e14 beside means a little off each count, as in #623, and small counts.
FIXED = [(1.0, 1e14, 1.1e14), (1.0, 3e14, 2.9e14), (0.5, 0, 5.0), (2.0, 1, 0.5), (1.0, 7, 3.2), (1.0, 2, 1e-8)]


def log_term(alpha, y, mu):
    a, n, m = mp.mpf(alpha), mp.mpf(y), mp.mpf(mu)
    size = 1 / a
    return n * mp.log(a * m / (1 + a * m)) - mp.log1p(a * m) / a + mp.loggamma(n + size) - mp.loggamma(n + 1) - mp.loggamma(size)


def drawn(rng):
    alpha = 10 ** rng.uniform(-8, 8)
    y = 0 if rng.random() < 0.1 else float(int(10 ** rng.uniform(0, 300 if rng.random() < 0.1 else 16)))
    if rng.random() < 0.5:
        mu = max(1e-300, y * (1 + (rng.random() - 0.5) * 10 ** -rng.uniform(0, 8)))
    else:
        mu = 10 ** rng.uniform(-16, 24)
    return alpha, y, mu


rng = random.Random(SEED)
cases = FIXED + [drawn(rng) for _ in range(CASES)]
entries = [{"alpha": alpha, "y": y, "mean": mu, "logLikelihood": float(log_term(alpha, y, mu))} for alpha, y, mu in cases]
OUT.write_text(json.dumps({"mpmath": mp.__version__, "seed": SEED, "cases": entries}, indent=1) + "\n")
print(f"{len(cases)} cases -> {OUT}")
