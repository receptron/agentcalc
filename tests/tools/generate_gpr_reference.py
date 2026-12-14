# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for GPR with fixed hyperparameters.

scikit-learn's GaussianProcessRegressor(kernel=ConstantKernel(amplitude) * k + WhiteKernel(noise),
optimizer=None, normalize_y=True), for k its RBF(length_scale), Matern(length_scale, nu) with nu 0.5, 1.5 or
2.5, or RationalQuadratic(length_scale, alpha): the predictive mean and standard deviation at new points
(predict(return_std=True)) and log_marginal_likelihood_value_. Points have one to three columns; values,
points and hyperparameters are rounded as typed data would be. A case whose fit warns or raises is drawn again.

Writes tests/engine/fixtures/gpr-reference.json, which tests/engine/test_gaussianProcess.ts compares the
engine against. Regenerate with:
    uv run tests/tools/generate_gpr_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
from sklearn.gaussian_process import GaussianProcessRegressor
from sklearn.gaussian_process.kernels import RBF, ConstantKernel, Matern, RationalQuadratic, WhiteKernel

SEED = 1735
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "gpr-reference.json"
CASES = 48
MATERN_SMOOTHNESSES = [0.5, 1.5, 2.5]
KERNEL_KINDS = ["rbf", "matern", "rational_quadratic"]
SIGNIFICANT_DIGITS = 3
AMPLITUDE_RANGE = (0.1, 10)
LENGTH_SCALE_RANGE = (0.2, 5)
NOISE_RANGE = (1e-3, 1)
ALPHA_RANGE = (0.2, 5)
TRAINING_ROWS = (2, 40)
POINT_WIDTHS = (1, 3)
POINT_RANGE = (-5, 5)
POINT_DECIMALS = [1, 2]
TREND_SCALE_RANGE = (0.5, 20)
TREND_SHIFT_RANGE = (-50, 50)
NOISE_SCALES = [0.1, 0.5, 2.0]
VALUE_DECIMALS = 2
ASKED_ROWS = (1, 8)
ASKED_RANGE = (-7, 7)
ASKED_DECIMALS = 2

rng = random.Random(SEED)
nprng = np.random.default_rng(SEED)


def log_uniform(low, high):
    """A value spread evenly in log between low and high, rounded to SIGNIFICANT_DIGITS significant digits."""
    return float(f"{10 ** rng.uniform(np.log10(low), np.log10(high)):.{SIGNIFICANT_DIGITS}g}")


def kernel_case():
    kind = rng.choice(KERNEL_KINDS)
    settings = {
        "kind": kind,
        "amplitude": log_uniform(*AMPLITUDE_RANGE),
        "length_scale": log_uniform(*LENGTH_SCALE_RANGE),
        "noise": log_uniform(*NOISE_RANGE),
    }
    if kind == "matern":
        settings["shape"] = rng.choice(MATERN_SMOOTHNESSES)
    if kind == "rational_quadratic":
        settings["shape"] = log_uniform(*ALPHA_RANGE)
    return settings


def sklearn_kernel(settings):
    kind, scale = settings["kind"], settings["length_scale"]
    if kind == "rbf":
        k = RBF(scale)
    elif kind == "matern":
        k = Matern(scale, nu=settings["shape"])
    else:
        k = RationalQuadratic(scale, alpha=settings["shape"])
    return ConstantKernel(settings["amplitude"]) * k + WhiteKernel(settings["noise"])


def gpr_case():
    rows, width = rng.randint(*TRAINING_ROWS), rng.randint(*POINT_WIDTHS)
    points = np.round(nprng.uniform(*POINT_RANGE, size=(rows, width)), rng.choice(POINT_DECIMALS))
    trend = np.sin(points).sum(axis=1) * rng.uniform(*TREND_SCALE_RANGE) + rng.uniform(*TREND_SHIFT_RANGE)
    values = np.round(trend + nprng.normal(scale=rng.choice(NOISE_SCALES), size=rows), VALUE_DECIMALS)
    asked = np.round(nprng.uniform(*ASKED_RANGE, size=(rng.randint(*ASKED_ROWS), width)), ASKED_DECIMALS)
    settings = kernel_case()
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        try:
            model = GaussianProcessRegressor(kernel=sklearn_kernel(settings), optimizer=None, normalize_y=True)
            model.fit(points, values)
            mean, deviation = model.predict(asked, return_std=True)
        except (Warning, ValueError, np.linalg.LinAlgError):
            return None
    return {
        **settings,
        "points": points.tolist(),
        "values": values.tolist(),
        "asked": asked.tolist(),
        "mean": mean.tolist(),
        "deviation": deviation.tolist(),
        "log_marginal_likelihood": float(model.log_marginal_likelihood_value_),
    }


cases = []
while len(cases) < CASES:
    case = gpr_case()
    if case is not None:
        cases.append(case)
OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
