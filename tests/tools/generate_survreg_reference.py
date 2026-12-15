# /// script
# requires-python = ">=3.10"
# dependencies = ["lifelines==0.30.3", "pandas==2.3.3"]
# ///
"""Reference answers for SURVREG, from lifelines' parametric accelerated failure time fitters, over samples drawn
from a fixed seed.

lifelines 0.30.3 needs pandas below 3, so this script runs apart from the other references, with pandas 2.3.3.

Each case is durations, event flags (1 the event, 0 censored), a row of covariates per subject and a distribution:
"weibull" (WeibullAFTFitter), "lognormal" (LogNormalAFTFitter) or "loglogistic" (LogLogisticAFTFitter), each
fitted with its defaults (an intercept, the shape a constant). Durations are drawn from one of the three models,
not always the one fitted, then censored at random; some are rounded to whole numbers so that times tie.

Recorded: the coefficients in SURVREG's order (each covariate, the intercept, then the shape parameter lifelines
fits: log ρ, log σ or log β), their standard errors, z, p and 95% limits (lifelines' summary), the log-likelihood,
AIC and each subject's predicted median
(predict_median). lifelines' default minimisers stop short of the maximum (by up to a part in a thousand in a
coefficient for the log-logistic), so the script sets the fitter's minimiser to Newton-CG with step tolerance
XTOL, as lifelines' own "try an alternate minimizer" advice does, keeps whichever of that fit and the default
fit has the higher log-likelihood, then restarts Newton-CG from it (lifelines' initial_point) and keeps the
restart where it climbs higher (recorded as "method").

A sample with fewer than MIN_DISTINCT distinct durations is drawn again: where every duration is the same the
likelihood has no maximum (σ runs to 0), lifelines stops wherever it is, and SURVREG answers #NUM!.

Writes tests/engine/fixtures/survreg-reference.json, which tests/engine/test_survreg.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_survreg_reference.py && yarn format
"""

import json
import math
import random
import warnings
from pathlib import Path

import pandas as pd
from lifelines import LogLogisticAFTFitter, LogNormalAFTFitter, WeibullAFTFitter
from lifelines.exceptions import ConvergenceError

SEED = 20261216
CASES = 150
XTOL = 1e-12
MIN_DISTINCT = 3
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "survreg-reference.json"
FITTERS = {
    "weibull": (WeibullAFTFitter, "lambda_", "rho_"),
    "lognormal": (LogNormalAFTFitter, "mu_", "sigma_"),
    "loglogistic": (LogLogisticAFTFitter, "alpha_", "beta_"),
}


def error_draw(rng, family):
    """One draw of the standardised log-time error W of the family."""
    if family == "weibull":
        return math.log(-math.log(1 - rng.random()))
    if family == "lognormal":
        return rng.gauss(0, 1)
    p = rng.random()
    return math.log(p / (1 - p))


def covariate_column(rng, size):
    kind = rng.choice(["normal", "binary", "uniform", "count"])
    if kind == "normal":
        return [round(rng.gauss(0, rng.choice([1, 3])), 3) for _ in range(size)]
    if kind == "binary":
        return [rng.choice([0, 1]) for _ in range(size)]
    if kind == "count":
        return [rng.randint(0, 5) for _ in range(size)]
    return [round(rng.uniform(-2, 2), 2) for _ in range(size)]


def durations_of(rng, rows, family, scale):
    intercept = rng.uniform(0.5, 3)
    beta = [rng.uniform(-0.8, 0.8) for _ in rows[0]]
    sigma = rng.choice([0.3, 0.6, 1.0, 1.5])
    times = [scale * math.exp(intercept + sum(b * x for b, x in zip(beta, row)) + sigma * error_draw(rng, family)) for row in rows]
    whole = rng.random() < 0.3
    return [max(1, round(t)) if whole else round(t, 4) or 0.0001 for t in times]


def fitted(fitter_class, frame, method, start=None):
    """lifelines' fit with its default minimiser (method None) or with `method`, from lifelines' own start or
    `start`; None where it does not converge."""
    fitter = fitter_class()
    options = {}
    if method is not None:
        fitter._scipy_fit_method = method
        options = {"xtol": XTOL}
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            return fitter.fit(frame.copy(), "T", "E", fit_options=options, initial_point=start)
    except ConvergenceError:
        return None


def best_fit(fitter_class, frame):
    """The highest log-likelihood among Newton-CG, the default minimiser, and Newton-CG restarted from the better."""
    fits = [(method, fitted(fitter_class, frame, method)) for method in ("Newton-CG", None)]
    method, fitter = max(((m, f) for m, f in fits if f is not None), key=lambda pair: pair[1].log_likelihood_)
    restart = fitted(fitter_class, frame, "Newton-CG", fitter.params_.values)
    if restart is not None and restart.log_likelihood_ > fitter.log_likelihood_:
        return f"{method or 'default'}, Newton-CG restart", restart
    return method or "default", fitter


def fit(distribution, durations, events, rows):
    fitter_class, scale_name, shape_name = FITTERS[distribution]
    names = [f"x{j + 1}" for j in range(len(rows[0]))]
    frame = pd.DataFrame(rows, columns=names)
    frame["T"] = durations
    frame["E"] = events
    method, fitter = best_fit(fitter_class, frame)
    labels = [(scale_name, name) for name in names] + [(scale_name, "Intercept"), (shape_name, "Intercept")]
    medians = fitter.predict_median(frame[names]).tolist()
    return {
        "coefficients": [float(fitter.params_.loc[label]) for label in labels],
        "standard_errors": [float(fitter.standard_errors_.loc[label]) for label in labels],
        "z": [float(fitter.summary.loc[label, "z"]) for label in labels],
        "p": [float(fitter.summary.loc[label, "p"]) for label in labels],
        "lower": [float(fitter.summary.loc[label, "coef lower 95%"]) for label in labels],
        "upper": [float(fitter.summary.loc[label, "coef upper 95%"]) for label in labels],
        "log_likelihood": float(fitter.log_likelihood_),
        "aic": float(fitter.AIC_),
        "medians": [float(m) for m in medians],
        "method": method,
    }


def case(rng):
    size = rng.choice([8, 12, 20, 40, 80, 150])
    width = rng.choice([1, 1, 2, 3])
    columns = [covariate_column(rng, size) for _ in range(width)]
    rows = [[column[i] for column in columns] for i in range(size)]
    family = rng.choice(list(FITTERS))
    durations = durations_of(rng, rows, family, rng.choice([1, 1, 0.01, 1000]))
    rate = rng.choice([0.5, 0.7, 0.9, 1.0])
    events = [1 if rng.random() < rate else 0 for _ in range(size)]
    events[0] = 1
    distribution = rng.choice(list(FITTERS))
    return {"distribution": distribution, "durations": durations, "events": events, "covariates": rows}


def main():
    rng = random.Random(SEED)
    cases = []
    while len(cases) < CASES:
        drawn = case(rng)
        if len(set(drawn["durations"])) < MIN_DISTINCT:
            continue
        try:
            cases.append({**drawn, **fit(drawn["distribution"], drawn["durations"], drawn["events"], drawn["covariates"])})
        except (ConvergenceError, ValueError, ZeroDivisionError):
            continue
    OUT.write_text(json.dumps({"seed": SEED, "lifelines": "0.30.3", "pandas": "2.3.3", "xtol": XTOL, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
