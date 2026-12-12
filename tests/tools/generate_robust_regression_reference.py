# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for RLM, QUANTREG and QUANTREG.PREDICT.

RLM: statsmodels' RLM(y, add_constant(X), M=HuberT(t) or TukeyBiweight(c)).fit() with its defaults (MAD
scale about 0, deviance convergence at 1e-8, at most 50 fits, H1 covariance): params, bse, scale and the
fit count. Cases that hit the 50-fit cap are kept with `settled: false`, which the engine answers #NUM!.

QUANTREG: the exact optimum of the check loss from scipy's linprog (HiGHS), with whether it is unique (each
coefficient's range over the β within a hair of the optimum), and statsmodels' QuantReg covariance (robust,
Epanechnikov kernel, Hall-Sheather bandwidth), pseudo R², bandwidth, sparsity and get_prediction(points)
.summary_frame(alpha)'s mean columns evaluated at that optimum: the tail of QuantReg.fit, run on the exact β.
statsmodels' own fit(q) stops within its tolerance short of the optimum; its coefficients, check loss and
whether it warned that it reached its iteration limit are kept under "statsmodels".

Writes tests/engine/fixtures/robust-regression-reference.json, which tests/engine/test_robustRegression.ts
compares the engine against. Regenerate with:
    uv run tests/tools/generate_robust_regression_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from numpy.linalg import pinv
from scipy import stats
from scipy.optimize import linprog
from scipy.stats import norm
from statsmodels.regression.quantile_regression import QuantReg, QuantRegResults, hall_sheather, kernels
from statsmodels.robust.norms import HuberT, TukeyBiweight

SEED = 1592
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "robust-regression-reference.json"
RLM_CASES = 30
QUANTREG_CASES = 30
DIGITS = 4
QUANTILES = [0.1, 0.25, 0.5, 0.75, 0.9]
ALPHAS = [0.05, 0.1]
# The β within this share of the least check loss, to measure whether the optimum is unique.
OPTIMUM_SLACK = 1e-10
UNIQUE_SPAN = 1e-7
ZERO_RESIDUAL = 1e-9


def data(rng: random.Random) -> tuple[list[float], list[list[float]]]:
    """y over one to three x columns with heavy-tailed noise and a few gross outliers."""
    n = rng.randint(12, 60)
    k = rng.randint(1, 3)
    xs = [[round(rng.gauss(0, rng.choice([1, 5, 20])), DIGITS) for _ in range(k)] for _ in range(n)]
    beta = [rng.uniform(-3, 3) for _ in range(k + 1)]
    ys = []
    for row in xs:
        noise = rng.gauss(0, 1) / max(rng.random(), 0.05) ** 0.5
        if rng.random() < 0.1:
            noise += rng.choice([-1, 1]) * rng.uniform(10, 40)
        ys.append(round(beta[0] + sum(b * x for b, x in zip(beta[1:], row)) + noise, DIGITS))
    return ys, xs


def rlm_case(rng: random.Random) -> dict:
    ys, xs = data(rng)
    norm = rng.choice(["huber", "bisquare"])
    tuning = None if rng.random() < 0.6 else round(rng.uniform(0.8, 3) * (1 if norm == "huber" else 3), 3)
    m = HuberT() if norm == "huber" else TukeyBiweight()
    if tuning is not None:
        m = HuberT(t=tuning) if norm == "huber" else TukeyBiweight(c=tuning)
    fit = sm.RLM(np.array(ys), sm.add_constant(np.array(xs)), M=m).fit()
    fits = int(fit.fit_history["iteration"])
    deviance = fit.fit_history["deviance"]
    settled = bool(abs(deviance[-1] - deviance[-2]) <= 1e-8)
    return {
        "kind": "rlm",
        "ys": ys,
        "xs": xs,
        "norm": norm,
        "tuning": tuning,
        "settled": settled,
        "params": fit.params.tolist(),
        "bse": fit.bse.tolist(),
        "scale": float(fit.scale),
        "fits": fits,
    }


def check_loss(residuals: np.ndarray, q: float) -> float:
    return float(np.sum(np.where(residuals < 0, (q - 1) * residuals, q * residuals)))


def lp_program(ys: np.ndarray, design: np.ndarray, q: float) -> tuple[np.ndarray, np.ndarray, list]:
    """min q·1ᵀu⁺ + (1 − q)·1ᵀu⁻ subject to Xβ + u⁺ − u⁻ = y, β free."""
    n, p = design.shape
    cost = np.concatenate([np.zeros(p), q * np.ones(n), (1 - q) * np.ones(n)])
    equalities = np.hstack([design, np.eye(n), -np.eye(n)])
    bounds = [(None, None)] * p + [(0, None)] * (2 * n)
    return cost, equalities, bounds


def lp_optimum(ys: np.ndarray, design: np.ndarray, q: float) -> tuple[float, np.ndarray, bool]:
    """The least check loss, a β reaching it, and whether that β is the only one: each coefficient's range
    over the β within a hair of the optimum, from two more programs per coefficient, is at most UNIQUE_SPAN."""
    cost, equalities, bounds = lp_program(ys, design, q)
    answer = linprog(cost, A_eq=equalities, b_eq=ys, bounds=bounds, method="highs")
    p = design.shape[1]
    beta = answer.x[:p]
    ceiling = answer.fun * (1 + OPTIMUM_SLACK) + OPTIMUM_SLACK
    spans = []
    for j in range(p):
        target = np.zeros_like(cost)
        target[j] = 1
        low = linprog(target, A_ub=[cost], b_ub=[ceiling], A_eq=equalities, b_eq=ys, bounds=bounds, method="highs")
        high = linprog(-target, A_ub=[cost], b_ub=[ceiling], A_eq=equalities, b_eq=ys, bounds=bounds, method="highs")
        spans.append(high.x[j] - low.x[j])
    unique = all(span <= UNIQUE_SPAN * (1 + abs(b)) for span, b in zip(spans, beta))
    return float(answer.fun), beta, unique


def covariance_at(fit, design: np.ndarray, y: np.ndarray, beta: np.ndarray, q: float):
    """The tail of statsmodels 0.15.0's QuantReg.fit (vcov="robust", kernel "epa", bandwidth "hsheather"),
    verbatim, at the exact optimum β instead of its iterate. The observations β interpolates keep a residual
    of exactly 0, as the vertex has them (rounding leaves them at ±1e-15)."""
    nobs = len(y)
    e = y - design @ beta
    e[np.abs(e) <= ZERO_RESIDUAL * (1 + np.max(np.abs(y)))] = 0
    iqre = stats.scoreatpercentile(e, 75) - stats.scoreatpercentile(e, 25)
    h = hall_sheather(nobs, q)
    h = min(np.std(y), iqre / 1.34) * (norm.ppf(q + h) - norm.ppf(q - h))
    fhat0 = 1.0 / (nobs * h) * np.sum(kernels["epa"](e / h))
    d = np.where(e > 0, (q / fhat0) ** 2, ((1 - q) / fhat0) ** 2)
    xtxi = pinv(np.dot(design.T, design))
    xtdx = np.dot(design.T * d[np.newaxis, :], design)
    vcov = xtxi @ xtdx @ xtxi
    exact = QuantRegResults(fit.model, beta, normalized_cov_params=vcov)
    exact.q = q
    return exact, h, 1.0 / fhat0


def quantreg_case(rng: random.Random) -> dict:
    ys, xs = data(rng)
    q = rng.choice(QUANTILES)
    alpha = rng.choice(ALPHAS)
    y, design = np.array(ys), sm.add_constant(np.array(xs))
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        fit = QuantReg(y, design).fit(q=q)
    optimum, beta, unique = lp_optimum(y, design, q)
    points = [[round(rng.gauss(0, 5), DIGITS) for _ in xs[0]] for _ in range(3)]
    exact, h, sparsity = covariance_at(fit, design, y, beta, q)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        frame = exact.get_prediction(sm.add_constant(np.array(points), has_constant="add")).summary_frame(alpha=alpha)
        bse = exact.bse.tolist()
    columns = ["mean", "mean_se", "mean_ci_lower", "mean_ci_upper"]
    return {
        "kind": "quantreg",
        "ys": ys,
        "xs": xs,
        "q": q,
        "statsmodels": {"settled": not caught, "params": fit.params.tolist(), "objective": check_loss(y - design @ fit.params, q)},
        "optimum": optimum,
        "unique": unique,
        "params": beta.tolist(),
        "bse": bse,
        "prsquared": float(exact.prsquared),
        "bandwidth": float(h),
        "sparsity": float(sparsity),
        "points": points,
        "alpha": alpha,
        "prediction": frame[columns].to_numpy().tolist(),
    }


def finite(value):
    """JSON has no NaN: a value statsmodels answers as NaN is written null (the engine's #DIV/0!)."""
    if isinstance(value, list):
        return [finite(item) for item in value]
    if isinstance(value, dict):
        return {key: finite(item) for key, item in value.items()}
    return None if isinstance(value, float) and not np.isfinite(value) else value


def main() -> None:
    rng = random.Random(SEED)
    cases = [rlm_case(rng) for _ in range(RLM_CASES)] + [quantreg_case(rng) for _ in range(QUANTREG_CASES)]
    OUT.write_text(json.dumps({"cases": finite(cases)}, indent=1, allow_nan=False) + "\n")


main()
