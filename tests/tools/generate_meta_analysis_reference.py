# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "pandas==3.1.2", "patsy==1.0.3", "statsmodels==0.15.0"]
# ///
"""Reference tables for META.ANALYSIS, from statsmodels.stats.meta_analysis.combine_effects.

Writes tests/engine/fixtures/meta-analysis-reference.json, which tests/engine/test_metaAnalysis.ts compares
the engine against. Each case is effects, variances and a method ("dl" for DerSimonian-Laird, "pm" for
Paule-Mandel). Each answer is statsmodels' with use_t=False and alpha=0.05: per study its effect, the
normal 95% interval and its share of the fixed and of the random weights; the fixed and the random pooled
effect with their intervals; Q, its chi-square p value on k - 1 degrees of freedom, I² in percent and τ².

Two answers differ from combine_effects as it stands:
- a negative DL τ² is taken as 0, the usual DerSimonian-Laird convention, so the random rows are then the
  fixed ones (combine_effects keeps it negative); I² below 0 is taken as 0 (combine_effects keeps
  1 - 1/H², -inf when Q is 0);
- PM's τ² is the root of its estimating equation, found here by brentq, where combine_effects stops its
  iteration within atol=1e-5 of the equation's value. Its iteration cannot be run tighter instead: a step
  can overshoot the root, and it then resets τ² to 0. Its default answer is checked to be within
  DEFAULT_PM_TOLERANCE of the root, and every random-effects value is combine_effects' own, run from the
  root (at_tau2).
Q is the exact sum over fractions, rounded once; combine_effects' Σwy² - (Σwy)²/Σw, which can cancel, is
checked against it.
Regenerate with:  uv run tests/tools/generate_meta_analysis_reference.py
"""

import json
import math
import random
from fractions import Fraction
from pathlib import Path

import numpy as np
from scipy import optimize
from statsmodels.stats import meta_analysis

SEED = 70
RANDOM_CASES = 24
ROOT_XTOL = 1e-300
ROOT_RTOL = 4 * np.finfo(float).eps
DEFAULT_PM_TOLERANCE = 1e-3
Q_TOLERANCE = 1e-11
Q_FLOOR = 1e-12
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "meta-analysis-reference.json"


def exact_q(effects, variances):
    weights = [1 / Fraction(v) for v in variances]
    total = sum(weights)
    mean = sum(w * Fraction(e) for w, e in zip(weights, effects)) / total
    return float(sum(w * (Fraction(e) - mean) ** 2 for w, e in zip(weights, effects)))


def estimating_equation(tau2, effects, variances):
    """PM's Σw(y - ȳw)² - (k - 1) at τ², w = 1/(v + τ²), summed about the weighted mean (two passes)."""
    weights = 1 / (variances + tau2)
    mean = weights.dot(effects) / weights.sum()
    return weights.dot((effects - mean) ** 2) - (len(effects) - 1)


def pm_root(effects, variances):
    """The root of PM's estimating equation, 0 when it is negative at 0. Σ(y - ȳ)²/(k - 1) bounds it."""
    if estimating_equation(0.0, effects, variances) <= 0:
        return 0.0
    upper = ((effects - effects.mean()) ** 2).sum() / (len(effects) - 1)
    return optimize.brentq(estimating_equation, 0.0, upper, args=(effects, variances), xtol=ROOT_XTOL, rtol=ROOT_RTOL)


def at_tau2(effects, variances, tau2):
    """combine_effects with τ² fixed: PM's iteration started there stops at once (its atol is huge). A root
    the equation puts a hair below 0 would be reset to 0, so it is taken an ulp lower until it is not."""
    while tau2 > 0 and estimating_equation(tau2, effects, variances) < 0:
        tau2 = math.nextafter(tau2, 0.0)
    result = meta_analysis.combine_effects(effects, variances, method_re="pm", tau2_start=tau2, atol=math.inf, maxiter=1)
    assert result.tau2 == tau2, (result.tau2, tau2)
    return result


def combined(effects, variances, method):
    if method == "dl":
        result = meta_analysis.combine_effects(effects, variances, method_re="dl")
        if result.tau2 < 0:
            return result, at_tau2(effects, variances, 0.0), 0.0
        return result, result, float(result.tau2)
    tau2 = pm_root(effects, variances)
    default = meta_analysis.combine_effects(effects, variances, method_re="pm")
    assert math.isclose(default.tau2, tau2, rel_tol=DEFAULT_PM_TOLERANCE, abs_tol=DEFAULT_PM_TOLERANCE * max(variances)), (default.tau2, tau2)
    result = at_tau2(effects, variances, tau2)
    return result, result, float(result.tau2)


def random_rows(result):
    """The random pooled row of `result`, whose τ² is 0 when the DL estimate was below it."""
    _, ci_random, _, _ = result.conf_int(alpha=0.05, use_t=False)
    return [float(result.mean_effect_re), float(ci_random[0]), float(ci_random[1])], result.weights_rel_re


def reference(effects, variances, method):
    effects = np.asarray(effects, dtype=float)
    variances = np.asarray(variances, dtype=float)
    result, random_source, tau2 = combined(effects, variances, method)
    if random_source is not result:
        assert random_source.tau2 == 0, "PM's τ² is 0 where DL's is negative"
    lower, upper = result.conf_int_samples(alpha=0.05, use_t=False)
    ci_fixed, _, _, _ = result.conf_int(alpha=0.05, use_t=False)
    random_row, random_weights = random_rows(random_source)
    q = float(result.q)
    exact = exact_q(effects, variances)
    assert abs(q - exact) <= Q_TOLERANCE * exact + Q_FLOOR, (q, exact)
    df = len(effects) - 1
    i2 = max(0.0, 1 - df / exact) * 100 if exact > 0 else 0.0
    return {
        "effects": effects.tolist(),
        "variances": variances.tolist(),
        "method": method,
        "studies": [
            [float(e), float(lo), float(hi), float(wf), float(wr)]
            for e, lo, hi, wf, wr in zip(effects, lower, upper, result.weights_rel_fe, random_weights)
        ],
        "fixed": [float(result.mean_effect_fe), float(ci_fixed[0]), float(ci_fixed[1])],
        "random": random_row,
        "q": exact,
        "df": df,
        "pval": float(result.test_homogeneity().pvalue),
        "i2": i2,
        "tau2": tau2,
    }


def random_case(rng):
    k = rng.randint(2, 15)
    scale = 2.0 ** rng.randint(-30, 30)
    spread = rng.choice([0.0, 0.3, 1.0, 3.0])
    effects = [scale * (rng.gauss(0, 1) + spread * rng.gauss(0, 1)) for _ in range(k)]
    variances = [scale * scale * math.exp(rng.gauss(-2, 1.5)) for _ in range(k)]
    return effects, variances


HAND_CASES = [
    # Five trials of a log odds ratio, heterogeneous.
    ([-0.89, -1.59, -1.35, -1.44, -0.22], [0.36, 0.19, 0.42, 0.02, 0.05]),
    # Two studies, the least META.ANALYSIS takes.
    ([0.5, 1.5], [0.1, 0.4]),
    # Homogeneous: DL's τ² is negative and taken as 0.
    ([0.10, 0.12, 0.11, 0.09], [0.04, 0.05, 0.03, 0.06]),
    # Every effect equal: Q is 0 and I² 0.
    ([0.3, 0.3, 0.3], [0.1, 0.2, 0.3]),
    # One study far more precise than the rest.
    ([1.0, 3.0, -2.0, 0.5], [1e-6, 1.0, 2.0, 0.5]),
]


def main():
    rng = random.Random(SEED)
    inputs = HAND_CASES + [random_case(rng) for _ in range(RANDOM_CASES)]
    cases = [reference(effects, variances, method) for effects, variances in inputs for method in ("dl", "pm")]
    OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


main()
