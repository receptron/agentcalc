# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "statsmodels==0.15.0"]
# ///
"""Reference answers for MNLOGIT, MNLOGIT.PREDICT and ORDLOGIT.

MNLOGIT: statsmodels' MNLogit(codes, add_constant(X)).fit() (Newton from zeros, the reference class the
first in sorted order): params and bse per non-reference class, pseudo R², log-likelihood, LL-Null, LLR
p-value, degrees of freedom, and predict(add_constant(points)). The labels are numbers or text; text is
sorted without regard to case, as SORT and CONFUSION.MATRIX sort it, and coded in that order. statsmodels'
LL-Null here comes from fitting the constant-only model, which stops a little short of its closed form.

ORDLOGIT: statsmodels' OrderedModel(codes, X, distr).fit(method="bfgs") refined by a second BFGS run
from its answer at a tight gradient tolerance: params (the x coefficients, then the first threshold and
the logs of the increments to the later ones), bse (from statsmodels' numerical Hessian), log-likelihood,
LL-Null, pseudo R² and LLR p-value. statsmodels' score here is numerical, so its optimum is good to its
step: the test compares coefficients and errors at a matching tolerance, and the log-likelihood tightly.

Writes tests/engine/fixtures/class-regression-reference.json, which tests/engine/test_classRegression.ts
compares the engine against. Regenerate with:
    uv run tests/tools/generate_class_regression_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
import statsmodels.api as sm
from statsmodels.miscmodels.ordinal_model import OrderedModel

SEED = 1597
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "class-regression-reference.json"
MNLOGIT_CASES = 24
ORDLOGIT_CASES = 24
DIGITS = 4
TEXT_LABELS = [["apple", "Banana", "cherry", "Date"], ["low", "Mid", "high"], ["b", "A", "c"]]
NUMBER_LABELS = [[0, 1, 2], [1, 2, 5], [-1, 0.5, 3, 10], [2, 7]]
TIGHT_GRADIENT = 1e-9
MAX_STEPS = 20000


def design(rng: random.Random, n: int, k: int) -> list[list[float]]:
    scales = [rng.choice([0.5, 1, 3]) for _ in range(k)]
    return [[round(rng.gauss(0, scale), DIGITS) for scale in scales] for _ in range(n)]


def multinomial(rng: random.Random, xs: list[list[float]], classes: int) -> list[int]:
    """Class codes drawn from a multinomial logit with random coefficients, every class present."""
    k = len(xs[0])
    beta = [[rng.uniform(-1.2, 1.2) for _ in range(k + 1)] for _ in range(classes - 1)]
    while True:
        codes = []
        for row in xs:
            etas = [0.0] + [b[0] + sum(c * x for c, x in zip(b[1:], row)) for b in beta]
            weights = np.exp(np.array(etas) - max(etas))
            codes.append(rng.choices(range(classes), weights=weights)[0])
        if len(set(codes)) == classes:
            return codes


def ordinal(rng: random.Random, xs: list[list[float]], classes: int, distr: str) -> list[int]:
    """Class codes from a latent x·β plus logistic or normal noise cut at random thresholds."""
    beta = [rng.uniform(-1.5, 1.5) for _ in xs[0]]
    cuts = sorted(rng.uniform(-1.5, 1.5) for _ in range(classes - 1))
    while True:
        codes = []
        for row in xs:
            noise = rng.gauss(0, 1) if distr == "probit" else np.log(1 / rng.random() - 1)
            latent = sum(b * x for b, x in zip(beta, row)) + noise
            codes.append(sum(latent > cut for cut in cuts))
        if len(set(codes)) == classes:
            return codes


def sort_key(label: float | str) -> tuple[int, float | str]:
    return (1, label.lower()) if isinstance(label, str) else (0, label)


def labelled(rng: random.Random, codes: list[int], classes: int) -> tuple[list[float | str], list[float | str]]:
    """The codes written as labels: numbers in order, or text whose case-blind order the codes follow."""
    pool = [labels for labels in TEXT_LABELS + NUMBER_LABELS if len(labels) >= classes]
    chosen = sorted(rng.choice(pool)[:classes], key=sort_key)
    return [chosen[code] for code in codes], chosen


def finite(values) -> list:
    return [float(v) if np.isfinite(v) else None for v in np.ravel(values)]


def mnlogit_case(rng: random.Random) -> dict:
    n = rng.randint(40, 160)
    k = rng.randint(1, 3)
    classes = rng.choice([2, 3, 3, 4])
    xs = design(rng, n, k)
    codes = multinomial(rng, xs, classes)
    labels, order = labelled(rng, codes, classes)
    result = sm.MNLogit(np.array(codes), sm.add_constant(np.array(xs), has_constant="add")).fit(disp=0, maxiter=100)
    points = design(rng, rng.randint(1, 4), k)
    return {
        "kind": "mnlogit",
        "xs": xs,
        "ys": labels,
        "classes": order,
        "converged": bool(result.mle_retvals["converged"]),
        # One column per non-reference class, each the constant then the x coefficients.
        "params": [finite(column) for column in np.asarray(result.params).T],
        "bse": [finite(column) for column in np.asarray(result.bse).T],
        "prsquared": float(result.prsquared),
        "llf": float(result.llf),
        "llnull": float(result.llnull),
        "llr_pvalue": float(result.llr_pvalue),
        "df_model": float(result.df_model),
        "df_resid": float(result.df_resid),
        "points": points,
        "probabilities": [finite(row) for row in result.predict(sm.add_constant(np.array(points), has_constant="add"))],
    }


def ordlogit_case(rng: random.Random) -> dict:
    n = rng.randint(40, 160)
    k = rng.randint(1, 3)
    classes = rng.choice([2, 3, 3, 4])
    distr = rng.choice(["logit", "probit"])
    xs = design(rng, n, k)
    codes = ordinal(rng, xs, classes, distr)
    labels, order = labelled(rng, codes, classes)
    model = OrderedModel(np.array(codes), np.array(xs), distr=distr)
    first = model.fit(method="bfgs", disp=0, maxiter=MAX_STEPS)
    result = model.fit(start_params=first.params, method="bfgs", disp=0, maxiter=MAX_STEPS, gtol=TIGHT_GRADIENT)
    return {
        "kind": "ordlogit",
        "xs": xs,
        "ys": labels,
        "classes": order,
        "distr": distr,
        "params": finite(result.params),
        "bse": finite(result.bse),
        "thresholds": finite(model.transform_threshold_params(result.params)[1:-1]),
        "prsquared": float(result.prsquared),
        "llf": float(result.llf),
        "llnull": float(result.llnull),
        "llr_pvalue": float(result.llr_pvalue),
        "df_model": float(result.df_model),
        "df_resid": float(result.df_resid),
    }


def main() -> None:
    rng = random.Random(SEED)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        cases = [mnlogit_case(rng) for _ in range(MNLOGIT_CASES)] + [ordlogit_case(rng) for _ in range(ORDLOGIT_CASES)]
        reference = {"cases": cases}
    OUT.write_text(json.dumps(reference, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
