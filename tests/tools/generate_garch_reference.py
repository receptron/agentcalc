# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "arch==9.0.0"]
# ///
"""Reference answers for GARCH.

arch 9.0.0's arch_model(returns, mean="Constant", vol="GARCH", p, q, dist="normal" or "t").fit(): the
parameters, their default "robust" standard errors, the log-likelihood and AIC, the conditional volatility
and forecast(horizon)'s variances; with the backcast and starting values arch uses. Each fit is also run again
from its optimum to a tight tolerance ("tight"), the optimum the engine's log-likelihood is pinned to. arch is
used only here, to produce test values; the engine has no runtime dependency on it.

Writes tests/engine/fixtures/garch-reference.json, which tests/engine/test_garch.ts compares the engine
against. Regenerate with:
    uv run tests/tools/generate_garch_reference.py && yarn format
"""

import json
import warnings
from pathlib import Path

import numpy as np
from arch import arch_model

SEED = 1602
# SLSQP run from the default fit's optimum until its function tolerance is negligible.
TIGHT = {"ftol": 1e-14, "maxiter": 5000}

# (points, p, q, dist, horizon, omega, alpha, beta, t degrees of freedom of the data or None)
CASES = [
    (500, 1, 1, "normal", 5, 0.1, 0.1, 0.85, None),
    (800, 1, 1, "t", 3, 0.05, 0.08, 0.9, 6),
    (400, 2, 1, "normal", 4, 0.2, 0.05, 0.8, None),
    (600, 1, 2, "normal", 2, 0.1, 0.15, 0.4, None),
    (300, 1, 1, "t", 6, 0.3, 0.2, 0.6, 5),
    (1000, 1, 1, "normal", 10, 0.02, 0.05, 0.93, None),
    (250, 2, 2, "t", 3, 0.1, 0.1, 0.7, 8),
    (200, 1, 0, "normal", 3, 0.5, 0.4, 0.0, None),
]


def garch_path(rng, points, omega, alpha, beta, freedom):
    shocks = np.zeros(points)
    variance = omega / max(1 - alpha - beta, 0.05)
    for t in range(points):
        draw = rng.standard_t(freedom) * np.sqrt((freedom - 2) / freedom) if freedom else rng.standard_normal()
        shocks[t] = np.sqrt(variance) * draw
        variance = omega + alpha * shocks[t] ** 2 + beta * variance
    return shocks + rng.uniform(-0.1, 0.1)


def floats(values):
    return [float(value) for value in np.asarray(values, dtype=float).ravel()]


def case(rng, spec):
    points, p, q, dist, horizon, omega, alpha, beta, freedom = spec
    returns = garch_path(rng, points, omega, alpha, beta, freedom)
    model = arch_model(returns, mean="Constant", vol="GARCH", p=p, q=q, dist=dist)
    fit = model.fit(disp="off")
    tight = model.fit(disp="off", starting_values=fit.params.values, options=dict(TIGHT))
    resids = returns - returns.mean()
    return {
        "returns": floats(returns),
        "p": p,
        "q": q,
        "dist": dist,
        "horizon": horizon,
        "names": list(fit.params.index),
        "backcast": float(model.volatility.backcast(resids)),
        "params": floats(fit.params),
        "bse": floats(fit.std_err),
        "llf": float(fit.loglikelihood),
        "aic": float(fit.aic),
        "bic": float(fit.bic),
        "converged": int(fit.convergence_flag) == 0,
        "volatility": floats(fit.conditional_volatility),
        "forecast": floats(fit.forecast(horizon=horizon, reindex=False).variance.values[-1]),
        "tightParams": floats(tight.params),
        "tightLlf": float(tight.loglikelihood),
    }


def main():
    warnings.simplefilter("ignore")
    rng = np.random.default_rng(SEED)
    cases = [case(rng, spec) for spec in CASES]
    out = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "garch-reference.json"
    out.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
