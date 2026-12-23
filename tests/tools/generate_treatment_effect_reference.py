# /// script
# requires-python = ">=3.11"
# dependencies = ["statsmodels==0.15.0", "numpy==2.5.5", "scipy==1.18.1"]
# ///
"""Reference answers for TREATMENT.EFFECT and PROPENSITY, over samples drawn from a fixed seed.

TREATMENT.EFFECT: statsmodels' TreatmentEffect(OLS(y, X), treat, results_select=Logit(treat, X).fit()), X a constant and
the covariates, with each method (ipw, ra, aipw, ipw_ra) and part (effect_group "all", 1, 0; aipw has "all" only). Each
row is TreatmentEffectResults' effect, sd, statistic, pvalue and conf_int() for ATE (ATT, ATC), POM0 and POM1.

statsmodels clips the propensity to [0.01, 0.99] (ipw, aipw) or [0.001, 0.999] (ipw_ra) inside its variance moments
only; every drawn sample keeps its propensities inside [0.01, 0.99], so the clip never acts.

statsmodels' _IPWRAGMM.momcond takes the propensity parameters as params[-6:], so ipw_ra's results run only with five
covariates. Samples with five covariates use statsmodels as installed. For other widths the generator replaces that one
slice with params[-self.k_select:] (it checks that the line is there) and checks the point estimates against
ipw_ra(return_results=False), which does not use it.

With one covariate, RA's and IPWRA's two effect moments are both multiples of x minus its mean over the part's
population, so the moments' covariance S is singular. statsmodels' GMM covariance (G' S^-1 G)^-1 inverts it, and either
raises LinAlgError or answers from rounding. For those the generator stops statsmodels at its GMM fit, keeps the GMM model
and start parameters it built (exact roots of the moments), and forms the exactly identified sandwich
G^-1 S G^-T / n itself from that model's momcond and its numerical gradient_momcond, S the moments' covariance about
their mean. The effect's and POM0's errors are its diagonal; POM1 = effect + POM0 takes the pair's sum.

PROPENSITY: Logit(treat, X).fit().predict().
Writes tests/engine/fixtures/treatment-effect-reference.json, which tests/engine/test_treatmentEffectReference.ts compares
the engine against. Regenerate with:  uv run tests/tools/generate_treatment_effect_reference.py && yarn format
"""

import inspect
import json
import textwrap
import warnings
from pathlib import Path

import numpy as np
import scipy.stats
import statsmodels.api as sm
import statsmodels.treatment.treatment_effects as te

SEED = 20261224
CASES = 30
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "treatment-effect-reference.json"
BOUNDS = (0.01, 0.99)
SLICE = "ps = params[-6:]"
UNPATCHED_WIDTH = 5
METHODS = {"ipw": "ipw", "ra": "ra", "aipw": "aipw", "ipwra": "ipw_ra"}
PARTS = {"ate": "all", "att": 1, "atc": 0}
SINGULAR_WITH_ONE = ("ra", "ipwra")
LABELS = {"ate": "ATE", "att": "ATT", "atc": "ATC"}


def patched_ipwra():
    """_IPWRAGMM.momcond with its propensity slice taken from the selection model's parameter count."""
    source = textwrap.dedent(inspect.getsource(te._IPWRAGMM.momcond))
    assert source.count(SLICE) == 1, "statsmodels' ipw_ra slice has changed"
    namespace = dict(vars(te))
    exec(source.replace(SLICE, "ps = params[-self.k_select:]"), namespace)
    return namespace["momcond"]


ORIGINAL_MOMCOND = te._IPWRAGMM.momcond
PATCHED_MOMCOND = patched_ipwra()


def draw(rng):
    """A sample whose logit propensities all lie inside BOUNDS, with an effect that varies with the first covariate."""
    while True:
        n = int(rng.integers(30, 90))
        width = int(rng.integers(1, 7))
        scales = 10.0 ** rng.integers(-1, 2, size=width)
        xs = rng.normal(size=(n, width)) * scales
        slopes = rng.normal(scale=0.6, size=width) / scales
        ts = (rng.uniform(size=n) < 1 / (1 + np.exp(-(rng.normal(scale=0.5) + xs @ slopes)))).astype(int)
        ys = 1 + 2 * ts + xs @ (rng.normal(size=width) / scales) + ts * xs[:, 0] / scales[0] + rng.normal(size=n)
        design = sm.add_constant(xs, has_constant="add")
        if not 4 * (width + 1) < min(ts.sum(), n - ts.sum()):
            continue
        selection = sm.Logit(ts, design).fit(disp=0)
        if BOUNDS[0] < selection.predict().min() and selection.predict().max() < BOUNDS[1]:
            return ys, ts, xs, design, selection


def rows_of(result, part):
    low, high = np.asarray(result.conf_int()).T
    labels = [LABELS[part], "POM0", "POM1"]
    return [[labels[i], result.effect[i], result.sd[i], result.statistic[i], result.pvalue[i], low[i], high[i]] for i in range(3)]


def estimate(model, method, part, width):
    """One method and part, ipw_ra patched for a width statsmodels' slice does not fit."""
    te._IPWRAGMM.momcond = ORIGINAL_MOMCOND if width == UNPATCHED_WIDTH else PATCHED_MOMCOND
    run = getattr(model, METHODS[method])
    if method == "aipw":
        return run()
    result = run(effect_group=PARTS[part])
    if method == "ipwra" and width != UNPATCHED_WIDTH:
        assert np.allclose(result.effect, run(return_results=False, effect_group=PARTS[part]), rtol=1e-12)
    return result


class Stopped(Exception):
    """Carries the GMM model and start parameters out of statsmodels' fit."""


def stop_at_fit(self, start_params, **_):
    raise Stopped(self, start_params)


def gmm_at_roots(model, method, part):
    """The GMM model statsmodels builds for the method and part, and its start parameters."""
    original = te._TEGMMGeneric1.fit
    te._TEGMMGeneric1.fit = stop_at_fit
    try:
        getattr(model, METHODS[method])(effect_group=PARTS[part])
    except Stopped as stopped:
        return stopped.args
    finally:
        te._TEGMMGeneric1.fit = original
    raise AssertionError("statsmodels did not reach its GMM fit")


def sandwich_rows(model, method, part):
    """The rows from the exactly identified sandwich, for the fits whose S statsmodels cannot invert."""
    te._IPWRAGMM.momcond = PATCHED_MOMCOND
    gmm, params = gmm_at_roots(model, method, part)
    moments = gmm.momcond(params)
    n = moments.shape[0]
    centred = moments - moments.mean(axis=0)
    inverse = np.linalg.inv(gmm.gradient_momcond(params))
    covariance = inverse @ (centred.T @ centred / n) @ inverse.T / n
    estimates = getattr(model, METHODS[method])(return_results=False, effect_group=PARTS[part])
    errors = np.sqrt([covariance[0, 0], covariance[1, 1], covariance[0, 0] + covariance[1, 1] + 2 * covariance[0, 1]])
    reach = scipy.stats.norm.ppf(0.975) * errors
    labels = [LABELS[part], "POM0", "POM1"]
    z = np.asarray(estimates) / errors
    return [
        [labels[i], estimates[i], errors[i], z[i], 2 * scipy.stats.norm.sf(abs(z[i])), estimates[i] - reach[i], estimates[i] + reach[i]]
        for i in range(3)
    ]


def case(rng):
    ys, ts, xs, design, selection = draw(rng)
    model = te.TreatmentEffect(sm.OLS(ys, design), ts, results_select=selection)
    answers = {}
    for method in METHODS:
        for part in PARTS if method != "aipw" else ["ate"]:
            if xs.shape[1] == 1 and method in SINGULAR_WITH_ONE:
                answers[f"{method}/{part}"] = sandwich_rows(model, method, part)
            else:
                answers[f"{method}/{part}"] = rows_of(estimate(model, method, part, xs.shape[1]), part)
    return {"ys": ys.tolist(), "ts": ts.tolist(), "xs": xs.tolist(), "propensity": selection.predict().tolist(), "answers": answers}


def main():
    warnings.simplefilter("ignore")
    rng = np.random.default_rng(SEED)
    cases = [case(rng) for _ in range(CASES)]
    assert any(len(each["xs"][0]) == UNPATCHED_WIDTH for each in cases), "no unpatched ipw_ra case"
    meta = {"seed": SEED, "statsmodels": sm.__version__}
    OUT.write_text(json.dumps({**meta, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
