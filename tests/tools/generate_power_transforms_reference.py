# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.2", "mpmath==1.3.0"]
# ///
"""Reference WINSORIZE, BOXCOX and YEOJOHNSON from scipy itself, over samples drawn from a fixed seed
(positive skewed data, data of both signs, ties, small and large magnitudes, two values):

- scipy.stats.mstats.winsorize(a, limits=(lower, upper)) for several limits, ties at the cut included;
- scipy.stats.boxcox(x, lmbda) and scipy.stats.yeojohnson(x, lmbda) at fixed lambdas, with
  scipy.stats.boxcox_llf and scipy.stats.yeojohnson_llf there (the likelihood the engine maximises);
- the maximum-likelihood lambda (lmbda left out) with the transformed values and the likelihood at it.

scipy's likelihoods lose digits for values close together (it takes the variance through logsumexp),
and its lambda is only as close as Brent's tolerance (about 1.5e-8) and that likelihood allow, so
mpmath at 50 digits gives the exact likelihood at each fixed lambda ("exact_llf") and the exact
maximising lambda with the transformed values there ("exact_lambda", "exact_values"); the test accepts
an answer that is closer to those than scipy's.

scipy's refusals are written as the engine's errors: "#NUM!" for Box-Cox of a value not above 0,
"#DIV/0!" for constant data.

Writes tests/engine/fixtures/power-transforms-reference.json, which
tests/engine/test_powerTransformsReference.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_power_transforms_reference.py && yarn format
(the fixture is committed as yarn format writes it)
"""

import json
import math
import random
from pathlib import Path

import mpmath as mp
import numpy as np
import scipy
from scipy import stats
from scipy.stats import mstats

mp.mp.dps = 50
SEED = 20261213
CASES = 70
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "power-transforms-reference.json"
LIMITS = [(0.1, 0.1), (0.0, 0.2), (0.05, 0.25), (0.5, 0.4), (0.0, 1.0)]
FIXED_LAMBDAS = [-1.5, 0.0, 0.5, 2.0]


def drawn(rng):
    shape = rng.choice(["lognormal", "uniform", "signed", "ties", "tiny", "huge"])
    n = rng.choice([2, 3, rng.randint(4, 12), rng.randint(12, 30)])
    if shape == "lognormal":
        values = [rng.lognormvariate(1, 0.8) for _ in range(n)]
    elif shape == "uniform":
        values = [rng.uniform(0.1, 50) for _ in range(n)]
    elif shape == "signed":
        values = [rng.gauss(0, 5) for _ in range(n)]
    elif shape == "ties":
        values = [float(rng.randint(1, 5)) for _ in range(n)]
    else:
        scale = 1e-6 if shape == "tiny" else 1e6
        values = [rng.uniform(0.5, 4) * scale for _ in range(n)]
    return shape, values


def number(value):
    value = float(value)
    return value if math.isfinite(value) else "#NUM!"


def fitted(transform, values):
    try:
        transformed, lmbda = transform(np.array(values))
    except ValueError as error:  # constant data, a value not above 0, or Yeo-Johnson's bounds crossing
        return "#DIV/0!" if "constant" in str(error) else "#NUM!"
    if not np.isfinite(lmbda):
        return "#NUM!"
    return {"lambda": float(lmbda), "values": [number(v) for v in transformed]}


def exact_boxcox(x, lmbda):
    return mp.log(x) if lmbda == 0 else mp.expm1(lmbda * mp.log(x)) / lmbda


def exact_yeojohnson(x, lmbda):
    if x >= 0:
        return mp.log1p(x) if lmbda == 0 else mp.expm1(lmbda * mp.log1p(x)) / lmbda
    return -mp.log1p(-x) if lmbda == 2 else -mp.expm1((2 - lmbda) * mp.log1p(-x)) / (2 - lmbda)


def exact_llf(kind, values, lmbda):
    xs = [mp.mpf(v) for v in values]
    lmbda = mp.mpf(lmbda)
    transform = exact_boxcox if kind == "boxcox" else exact_yeojohnson
    ys = [transform(x, lmbda) for x in xs]
    mean = sum(ys) / len(ys)
    variance = sum((y - mean) ** 2 for y in ys) / len(ys)
    if kind == "boxcox":
        jacobian = (lmbda - 1) * sum(mp.log(x) for x in xs)
    else:
        jacobian = (lmbda - 1) * sum(mp.sign(x) * mp.log1p(abs(x)) for x in xs)
    return jacobian - len(xs) / mp.mpf(2) * mp.log(variance)


def slope_root(kind, values, start):
    try:
        return mp.findroot(lambda lmbda: mp.diff(lambda t: exact_llf(kind, values, t), lmbda), mp.mpf(start))
    except (ValueError, ZeroDivisionError):
        return None


def exact_maximum(kind, values, start):
    """The lambda where the exact likelihood's slope is 0, sought from scipy's and from 0 (scipy's
    lambda is far off where the likelihood is flat, as for two values), the likelier one; or None."""
    roots = [root for root in (slope_root(kind, values, start), slope_root(kind, values, 0)) if root is not None]
    return max(roots, key=lambda root: exact_llf(kind, values, root)) if roots else None


def with_exact(kind, values, found):
    if not isinstance(found, dict) or found["llf"] is None:
        return found
    best = exact_maximum(kind, values, found["lambda"])
    if best is not None:
        transform = exact_boxcox if kind == "boxcox" else exact_yeojohnson
        found["exact_lambda"] = float(best)
        found["exact_values"] = [float(transform(mp.mpf(v), best)) for v in values]
    return found


def boxcox_fit(values):
    if len(set(values)) < 2:
        return "#DIV/0!" if min(values) > 0 else "#NUM!"
    if min(values) <= 0:
        return "#NUM!"
    found = fitted(stats.boxcox, values)
    if isinstance(found, dict):
        found["llf"] = float(stats.boxcox_llf(found["lambda"], values))
    return with_exact("boxcox", values, found)


def yeojohnson_fit(values):
    if all(v == 0 for v in values):
        return {"lambda": 1.0, "values": [0.0] * len(values), "llf": None}
    if len(set(values)) < 2:
        return "#DIV/0!"
    found = fitted(stats.yeojohnson, values)
    if isinstance(found, dict):
        found["llf"] = float(stats.yeojohnson_llf(found["lambda"], values))
    return with_exact("yeojohnson", values, found)


def at_lambdas(values):
    positive = min(values) > 0
    rows = []
    for lmbda in FIXED_LAMBDAS:
        row = {"lambda": lmbda, "yeojohnson": [number(v) for v in stats.yeojohnson(np.array(values), lmbda)]}
        if len(set(values)) > 1:
            row["yeojohnson_llf"] = number(stats.yeojohnson_llf(lmbda, values))
            row["yeojohnson_exact_llf"] = float(exact_llf("yeojohnson", values, lmbda))
        if positive:
            row["boxcox"] = [number(v) for v in stats.boxcox(np.array(values), lmbda)]
            if len(set(values)) > 1:
                row["boxcox_llf"] = number(stats.boxcox_llf(lmbda, values))
                row["boxcox_exact_llf"] = float(exact_llf("boxcox", values, lmbda))
        rows.append(row)
    return rows


def case(rng, fixed=None):
    shape, values = fixed or drawn(rng)
    winsorized = [
        {"lower": lower, "upper": upper, "values": [float(v) for v in mstats.winsorize(np.array(values), limits=(lower, upper))]}
        for lower, upper in LIMITS
    ]
    return {
        "shape": shape,
        "values": values,
        "winsorize": winsorized,
        "fixed": at_lambdas(values),
        "boxcox": boxcox_fit(values),
        "yeojohnson": yeojohnson_fit(values),
    }


FIXED = [
    ("issue_winsorize", [1.0, 2, 3, 4, 5, 6, 7, 8, 9, 100]),
    ("issue_boxcox", [1.2, 2.5, 3.1, 4.8, 7.9, 12.4, 20.1, 33.0]),
    ("issue_yeojohnson", [-2.0, -0.5, 0, 1, 3.5, 8]),
    ("constant", [3.0, 3.0, 3.0]),
    ("zeros", [0.0, 0.0, 0.0]),
    ("with_zero", [0.0, 1.0, 2.0, 5.0]),
    ("negative", [-4.0, -1.5, -0.25, -3.0]),
    ("huge_both_signs", [-1e150, 2.0, 5e149]),
    ("tiny_both_signs", [0.00021199142303807573, -0.00041789284035220194, 0.00020110762731091243, -0.00042551997480870995]),
]


def main():
    rng = random.Random(SEED)
    cases = [case(rng, fixed) for fixed in FIXED] + [case(rng) for _ in range(CASES)]
    payload = {"seed": SEED, "scipy": scipy.__version__, "cases": cases}
    OUT.write_text(json.dumps(payload) + "\n")


if __name__ == "__main__":
    main()
