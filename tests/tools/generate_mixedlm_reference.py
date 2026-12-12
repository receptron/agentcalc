# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for MIXEDLM and MIXEDLM.RANDOM.

statsmodels' MixedLM(y, add_constant(X), groups, exog_re=Z).fit(reml=...), Z a column of ones (a random
intercept) and optionally the random-slope columns: the fixed effects with their standard errors, the
random-effects covariance (scaled), its standard errors as summary() writes them, the scale, the
log-likelihood (restricted under REML) and the predicted random effects of each group. statsmodels stops at
its optimiser's gradient tolerance, so its optimum is good to a few digits in the parameters while the
log-likelihood there is flat: the test pins the log-likelihood tightly and the parameters to a stated
tolerance. llf_direct is the log-likelihood at statsmodels' Ψ computed from each group's V directly; near a
singular Ψ statsmodels' own value loses digits, and the engine must reach at least llf_direct. Cases where
statsmodels warns of anything but a boundary optimum, or its standard errors are not finite, are skipped;
the last few have no group effect, and statsmodels reports the variance at the boundary.

Writes tests/engine/fixtures/mixedlm-reference.json, which tests/engine/test_mixedLm.ts compares the
engine against. Regenerate with:
    uv run tests/tools/generate_mixedlm_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
from statsmodels.regression.mixed_linear_model import MixedLM
from statsmodels.tools.sm_exceptions import ConvergenceWarning

SEED = 1603
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "mixedlm-reference.json"
CASES = 24
# Two random slopes: statsmodels converges on few such draws, so some are asked for.
TWO_SLOPE_CASES = 3
# Data with no group effect, where the REML variance lies on the boundary (0).
BOUNDARY_CASES = 3
DIGITS = 3
TEXT_GROUPS = ["north", "South", "east", "West", "centre", "Coast", "hill", "Lake", "port", "Vale"]


def draw(rng: random.Random, boundary: bool = False, two_slopes: bool = False) -> dict:
    groups = rng.randint(4, 10)
    variables = rng.randint(2, 3) if two_slopes else rng.randint(1, 3)
    slopes = 2 if two_slopes else 0 if boundary else min(variables, rng.choice([0, 0, 1, 1, 2]) if variables >= 2 else rng.choice([0, 1]))
    names = TEXT_GROUPS[:groups] if rng.random() < 0.5 else sorted(rng.sample(range(1, 50), groups))
    beta = [rng.uniform(-2, 2) for _ in range(variables + 1)]
    spread = [0.0 if boundary else rng.uniform(0.3, 1.5)] + [rng.uniform(0.2, 0.8) for _ in range(slopes)]
    rows = []
    for name in names:
        effects = [rng.gauss(0, s) for s in spread]
        for _ in range(rng.randint(3, 8)):
            xs = [round(rng.gauss(0, 1), DIGITS) for _ in range(variables)]
            mean = beta[0] + effects[0] + sum(b * x for b, x in zip(beta[1:], xs))
            mean += sum(e * x for e, x in zip(effects[1:], xs))
            rows.append([round(mean + rng.gauss(0, 1), DIGITS), name, *xs])
    rng.shuffle(rows)
    return {"rows": rows, "variables": variables, "slopes": slopes, "reml": rng.random() < 0.75, "boundary": boundary}


def direct_llf(y, exog, exog_re, groups, psi, reml: bool) -> float:
    """The (restricted) log-likelihood at Ψ from each group's V = I + ZΨZᵀ directly, as the engine computes
    it. statsmodels goes through log|Ψ| (Sherman-Morrison-Woodbury), which loses digits as Ψ nears singular."""
    n, p = exog.shape
    fac = n - p if reml else n
    blocks = []
    for g in np.unique(groups):
        rows = groups == g
        v = np.eye(rows.sum()) + exog_re[rows] @ psi @ exog_re[rows].T
        blocks.append((rows, np.linalg.inv(v), np.linalg.slogdet(v)[1]))
    information = sum(exog[rows].T @ vi @ exog[rows] for rows, vi, _ in blocks)
    moment = sum(exog[rows].T @ vi @ y[rows] for rows, vi, _ in blocks)
    beta = np.linalg.solve(information, moment)
    qf = sum((y[rows] - exog[rows] @ beta) @ vi @ (y[rows] - exog[rows] @ beta) for rows, vi, _ in blocks)
    value = -sum(ld for _, _, ld in blocks) / 2 - fac * np.log(qf) / 2
    if reml:
        value -= np.linalg.slogdet(information)[1] / 2
    return float(value - fac * np.log(2 * np.pi) / 2 + fac * np.log(fac) / 2 - fac / 2)


def design(case: dict) -> tuple:
    """y, the fixed and random design matrices, the group codes and the labels in sorted order."""
    rows = case["rows"]
    labels = [row[1] for row in rows]
    x = np.array([row[2:] for row in rows])
    exog = np.column_stack([np.ones(len(rows)), x])
    exog_re = np.column_stack([np.ones(len(rows)), x[:, : case["slopes"]]])
    order = sorted(set(labels), key=lambda v: (isinstance(v, str), str(v).lower() if isinstance(v, str) else v))
    codes = {label: index for index, label in enumerate(order)}
    return np.array([row[0] for row in rows]), exog, exog_re, np.array([codes[label] for label in labels]), order


def fitted(y, exog, exog_re, groups, case: dict):
    """statsmodels' fit, or None where it fails or warns of anything but the boundary the case expects."""
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            result = MixedLM(y, exog, groups, exog_re=exog_re).fit(reml=case["reml"])
        except np.linalg.LinAlgError:
            return None
    trouble = [w for w in caught if issubclass(w.category, ConvergenceWarning) and "boundary" not in str(w.message)]
    at_boundary = len([w for w in caught if "boundary" in str(w.message)]) > 0
    finite = np.all(np.isfinite(np.asarray(result.bse)))
    return result if not trouble and at_boundary == case["boundary"] and finite else None


def covariance_fields(result, k_fe: int, k: int) -> dict:
    """cov_re's lower triangle row by row, and its standard errors as statsmodels' summary gives them."""
    cov_re = np.asarray(result.cov_re)
    bse = np.asarray(result.bse)
    return {
        "cov_re": [float(cov_re[i, j]) for i in range(k) for j in range(i + 1)],
        "cov_re_se": [float(np.sqrt(result.scale) * bse[k_fe + j]) for j in range(k * (k + 1) // 2)],
    }


def fit(case: dict) -> dict | None:
    y, exog, exog_re, groups, order = design(case)
    result = fitted(y, exog, exog_re, groups, case)
    if result is None:
        return None
    return {
        **case,
        "fe_params": [float(v) for v in result.fe_params],
        "bse_fe": [float(v) for v in np.asarray(result.bse_fe)],
        **covariance_fields(result, exog.shape[1], exog_re.shape[1]),
        "scale": float(result.scale),
        "llf": float(result.llf),
        "llf_direct": direct_llf(y, exog, exog_re, groups, np.asarray(result.cov_re_unscaled), case["reml"]),
        "groups": order,
        "random_effects": [[float(v) for v in np.asarray(result.random_effects[code])] for code in range(len(order))],
    }


def main() -> None:
    rng = random.Random(SEED)
    cases = []
    while len(cases) < CASES + TWO_SLOPE_CASES + BOUNDARY_CASES:
        answer = fit(draw(rng, len(cases) >= CASES + TWO_SLOPE_CASES, CASES <= len(cases) < CASES + TWO_SLOPE_CASES))
        if answer is not None:
            cases.append(answer)
    OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")


if __name__ == "__main__":
    main()
