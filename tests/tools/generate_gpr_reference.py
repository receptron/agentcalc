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

rng = random.Random(SEED)
nprng = np.random.default_rng(SEED)


def log_uniform(low, high):
    """A value spread evenly in log between low and high, rounded to three significant digits."""
    return float(f"{10 ** rng.uniform(np.log10(low), np.log10(high)):.3g}")


def kernel_case():
    kind = rng.choice(["rbf", "matern", "rational_quadratic"])
    settings = {
        "kind": kind,
        "amplitude": log_uniform(0.1, 10),
        "length_scale": log_uniform(0.2, 5),
        "noise": log_uniform(1e-3, 1),
    }
    if kind == "matern":
        settings["shape"] = rng.choice(MATERN_SMOOTHNESSES)
    if kind == "rational_quadratic":
        settings["shape"] = log_uniform(0.2, 5)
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
    rows, width = rng.randint(2, 40), rng.randint(1, 3)
    points = np.round(nprng.uniform(-5, 5, size=(rows, width)), rng.choice([1, 2]))
    trend = np.sin(points).sum(axis=1) * rng.uniform(0.5, 20) + rng.uniform(-50, 50)
    values = np.round(trend + nprng.normal(scale=rng.choice([0.1, 0.5, 2.0]), size=rows), 2)
    asked = np.round(nprng.uniform(-7, 7, size=(rng.randint(1, 8), width)), 2)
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
