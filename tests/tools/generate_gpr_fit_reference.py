# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for GPR fitting the hyperparameters left out.

scikit-learn's GaussianProcessRegressor(kernel=ConstantKernel(amplitude) * k + WhiteKernel(noise),
normalize_y=True) with its default optimizer (L-BFGS-B from every free hyperparameter at 1, bounds (1e-5, 1e5),
no restarts); a given hyperparameter has "fixed" bounds. k is RBF(length_scale), Matern(length_scale, nu) or
RationalQuadratic(length_scale, alpha). Each case records the fitted hyperparameters, log_marginal_likelihood_value_
and the predictive mean and standard deviation at new points.

A case is kept only when the fit raises no warning (so the search settled), and searches from random starts
(drawn as scikit-learn's n_restarts_optimizer draws them) find no higher likelihood and no other maximum within
NEAR_TIE of it: where two maxima nearly tie, which one a search reaches depends on its path, and the engine's
quasi-Newton path is not L-BFGS-B's. Points, values and given hyperparameters are rounded as typed data would be.
A case with nothing to fit is drawn again. The cases dropped are counted.

Writes tests/engine/fixtures/gpr-fit-reference.json, which tests/engine/test_gaussianProcessFit.ts compares the
engine against. Regenerate with:
    uv run tests/tools/generate_gpr_fit_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
from sklearn.gaussian_process import GaussianProcessRegressor
from sklearn.gaussian_process.kernels import RBF, ConstantKernel, Matern, RationalQuadratic, WhiteKernel

SEED = 17351
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "gpr-fit-reference.json"
CASES = 36
KERNEL_KINDS = ["rbf", "matern", "rational_quadratic"]
MATERN_SMOOTHNESSES = [0.5, 1.5, 2.5]
SIGNIFICANT_DIGITS = 3
GIVEN_CHANCE = 0.3
AMPLITUDE_RANGE = (0.1, 10)
LENGTH_SCALE_RANGE = (0.2, 5)
NOISE_RANGE = (1e-3, 1)
ALPHA_RANGE = (0.2, 5)
TRAINING_ROWS = (4, 50)
POINT_WIDTHS = (1, 2)
POINT_RANGE = (-5, 5)
POINT_DECIMALS = 2
TREND_SCALE_RANGE = (0.5, 20)
TREND_SHIFT_RANGE = (-50, 50)
NOISE_SCALES = [0.1, 0.5, 2.0]
VALUE_DECIMALS = 2
ASKED_ROWS = (1, 6)
ASKED_RANGE = (-7, 7)
ASKED_DECIMALS = 2
RESTARTS = 12
# A restart counts as higher only past this relative margin, the searches' own settling noise.
HIGHER_MARGIN = 1e-9
# Another maximum this close (relative) is a near tie, and one this far away in some log hyperparameter is another.
NEAR_TIE = 1e-4
APART_IN_LOG = 0.1

rng = random.Random(SEED)
nprng = np.random.default_rng(SEED)


def log_uniform(low, high):
    """A value spread evenly in log between low and high, rounded to SIGNIFICANT_DIGITS significant digits."""
    return float(f"{10 ** rng.uniform(np.log10(low), np.log10(high)):.{SIGNIFICANT_DIGITS}g}")


def maybe(draw):
    """A drawn value GIVEN_CHANCE of the time, else None (left out, to be fitted)."""
    return draw() if rng.random() < GIVEN_CHANCE else None


def kernel_case():
    kind = rng.choice(KERNEL_KINDS)
    settings = {
        "kind": kind,
        "amplitude": maybe(lambda: log_uniform(*AMPLITUDE_RANGE)),
        "length_scale": maybe(lambda: log_uniform(*LENGTH_SCALE_RANGE)),
        "noise": maybe(lambda: log_uniform(*NOISE_RANGE)),
    }
    if kind == "matern":
        settings["shape"] = rng.choice(MATERN_SMOOTHNESSES)
    if kind == "rational_quadratic":
        settings["shape"] = maybe(lambda: log_uniform(*ALPHA_RANGE))
    return settings


def held(value):
    """scikit-learn's start for a free hyperparameter, or its fixed bounds for a given one. A given value goes
    through the log/exp round trip first, as the engine applies it to every hyperparameter given (scikit-learn's
    theta setter skips fixed ones, so it would otherwise keep the value as written)."""
    return (1.0, (1e-5, 1e5)) if value is None else (float(np.exp(np.log(value))), "fixed")


def sklearn_kernel(settings):
    kind = settings["kind"]
    scale, scale_bounds = held(settings["length_scale"])
    if kind == "rbf":
        k = RBF(scale, length_scale_bounds=scale_bounds)
    elif kind == "matern":
        k = Matern(scale, length_scale_bounds=scale_bounds, nu=settings["shape"])
    else:
        alpha, alpha_bounds = held(settings["shape"])
        k = RationalQuadratic(scale, alpha, length_scale_bounds=scale_bounds, alpha_bounds=alpha_bounds)
    amplitude, amplitude_bounds = held(settings["amplitude"])
    noise, noise_bounds = held(settings["noise"])
    return ConstantKernel(amplitude, amplitude_bounds) * k + WhiteKernel(noise, noise_bounds)


def fitted_values(kernel, kind):
    params = kernel.get_params()
    values = {
        "amplitude": params["k1__k1__constant_value"],
        "length_scale": params["k1__k2__length_scale"],
        "noise": params["k2__noise_level"],
    }
    if kind == "rational_quadratic":
        values["shape"] = params["k1__k2__alpha"]
    return {name: float(value) for name, value in values.items()}


def restart_maxima(model, points, values):
    """The likelihood and log hyperparameters a search reaches from each random start."""
    kernel = model.kernel_
    if kernel.theta.size == 0:
        return []
    bounds = kernel.bounds
    found = []
    for _ in range(RESTARTS):
        start = nprng.uniform(bounds[:, 0], bounds[:, 1])
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            try:
                restarted = GaussianProcessRegressor(kernel=kernel.clone_with_theta(start), normalize_y=True)
                restarted.fit(points, values)
            except (ValueError, np.linalg.LinAlgError):
                continue
        found.append((restarted.log_marginal_likelihood_value_, restarted.kernel_.theta))
    return found


def is_clear_maximum(model, points, values):
    """No restart higher, and none at another maximum within NEAR_TIE."""
    best, theta = model.log_marginal_likelihood_value_, model.kernel_.theta
    for likelihood, other in restart_maxima(model, points, values):
        if likelihood > best + HIGHER_MARGIN * abs(best):
            return False
        if likelihood > best - NEAR_TIE * abs(best) and np.max(np.abs(other - theta)) > APART_IN_LOG:
            return False
    return True


def gpr_case():
    rows, width = rng.randint(*TRAINING_ROWS), rng.randint(*POINT_WIDTHS)
    points = np.round(nprng.uniform(*POINT_RANGE, size=(rows, width)), POINT_DECIMALS)
    trend = np.sin(points).sum(axis=1) * rng.uniform(*TREND_SCALE_RANGE) + rng.uniform(*TREND_SHIFT_RANGE)
    values = np.round(trend + nprng.normal(scale=rng.choice(NOISE_SCALES), size=rows), VALUE_DECIMALS)
    asked = np.round(nprng.uniform(*ASKED_RANGE, size=(rng.randint(*ASKED_ROWS), width)), ASKED_DECIMALS)
    settings = kernel_case()
    adjustable = ["amplitude", "length_scale", "noise"] + (["shape"] if settings["kind"] == "rational_quadratic" else [])
    if all(settings[name] is not None for name in adjustable):
        return "fixed"
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        try:
            model = GaussianProcessRegressor(kernel=sklearn_kernel(settings), normalize_y=True)
            model.fit(points, values)
            mean, deviation = model.predict(asked, return_std=True)
        except (Warning, ValueError, np.linalg.LinAlgError):
            return None
    likelihood = float(model.log_marginal_likelihood_value_)
    if not is_clear_maximum(model, points, values):
        return "tie"
    return {
        **settings,
        "points": points.tolist(),
        "values": values.tolist(),
        "asked": asked.tolist(),
        "fitted": fitted_values(model.kernel_, settings["kind"]),
        "mean": mean.tolist(),
        "deviation": deviation.tolist(),
        "log_marginal_likelihood": likelihood,
    }


cases = []
dropped = {"warned": 0, "tie": 0, "fixed": 0}
while len(cases) < CASES:
    case = gpr_case()
    if case is None:
        dropped["warned"] += 1
    elif isinstance(case, str):
        dropped[case] += 1
    else:
        cases.append(case)
OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}; dropped {dropped}")
