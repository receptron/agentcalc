# /// script
# requires-python = ">=3.10"
# dependencies = ["scipy==1.18.1", "numpy==2.5.5", "pandas==3.1.2", "pingouin==0.7.0"]
# ///
"""Reference answers for MVNORM.DIST, MVT.DIST, HOTELLING.TEST, BOXM.TEST and MAUCHLY.TEST, from scipy and
pingouin themselves, over data drawn from a fixed seed.

- density: scipy.stats.multivariate_normal.pdf(x, mean, cov) and multivariate_t.pdf(x, loc, shape, df) at a
  few points, the covariance a random positive definite matrix of size 1 to 4.
- hotelling: pingouin.multivariate_ttest(X, Y, paired): one-sample against 0 (Y None), against a given mean
  (Y one-dimensional), paired, and two-sample, on two to four variables (pingouin fails on one: np.cov
  answers a scalar). pingouin asks for at least five rows of X.
- boxm: pingouin.box_m on two to four groups of one to three variables, sizes equal or not.
- mauchly: pingouin.sphericity(data, method="mauchly") on three to five conditions.

Writes tests/engine/fixtures/multivariate-tests-reference.json, which
tests/engine/test_multivariateTestsReference.ts compares the engine against.
Regenerate with:  uv run tests/tools/generate_multivariate_tests_reference.py && yarn format
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pingouin as pg
from scipy import stats

SEED = 20261214
CASES = 60
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "multivariate-tests-reference.json"


def rounded(array):
    return np.round(np.asarray(array, dtype=float), 2)


def definite(rng, k):
    a = rounded(rng.normal(size=(k, k)))
    return rounded(a @ a.T + np.eye(k) * rng.uniform(0.1, 1.5))


def density_case(rng):
    k = int(rng.integers(1, 5))
    cov = definite(rng, k)
    mean = rounded(rng.normal(size=k) * 2)
    points = rounded(mean + rng.normal(size=(int(rng.integers(1, 5)), k)) * 1.5)
    df = float(rng.choice([1, 2.5, 5, 30]))
    return {
        "kind": "density",
        "x": points.tolist(),
        "mean": mean.tolist(),
        "cov": cov.tolist(),
        "df": df,
        "normal": [float(v) for v in np.atleast_1d(stats.multivariate_normal.pdf(points, mean, cov))],
        "student": [float(v) for v in np.atleast_1d(stats.multivariate_t.pdf(points, mean, cov, df=df))],
    }


def hotelling_answer(result):
    row = result.iloc[0]
    return [float(row["T2"]), float(row["F"]), float(row["df1"]), float(row["df2"]), float(row["pval"])]


def hotelling_case(rng):
    k = int(rng.integers(2, 5))
    nx = int(rng.integers(max(5, k + 1), 25))
    shift = rng.choice([0.0, 0.3, 1.0])
    x = rounded(rng.normal(size=(nx, k)) + shift)
    mode = rng.choice(["zero", "mu", "paired", "two"])
    if mode == "zero":
        return {"kind": "hotelling", "mode": mode, "x": x.tolist(), "y": None, "answer": hotelling_answer(pg.multivariate_ttest(x))}
    if mode == "mu":
        mu = rounded(rng.normal(size=k) * 0.5)
        return {"kind": "hotelling", "mode": mode, "x": x.tolist(), "y": [mu.tolist()], "answer": hotelling_answer(pg.multivariate_ttest(x, Y=mu))}
    if mode == "paired":
        y = rounded(x + rng.normal(size=(nx, k)) * 0.8 + shift * 0.5)
        answer = pg.multivariate_ttest(x, Y=y, paired=True)
        return {"kind": "hotelling", "mode": mode, "x": x.tolist(), "y": y.tolist(), "answer": hotelling_answer(answer)}
    y = rounded(rng.normal(size=(int(rng.integers(max(2, k), 25)), k)))
    return {"kind": "hotelling", "mode": mode, "x": x.tolist(), "y": y.tolist(), "answer": hotelling_answer(pg.multivariate_ttest(x, Y=y))}


def boxm_case(rng):
    groups = int(rng.integers(2, 5))
    p = int(rng.integers(1, 4))
    equal = rng.random() < 0.4
    size = int(rng.integers(p + 2, 15))
    sizes = [size] * groups if equal else [int(rng.integers(p + 2, 15)) for _ in range(groups)]
    labels = [label for group, count in enumerate(sizes) for label in [f"g{group}"] * count]
    order = rng.permutation(len(labels))
    labels = [labels[at] for at in order]
    data = rounded(rng.normal(size=(len(labels), p)) * rng.uniform(0.5, 2, size=p))
    frame = pd.DataFrame(data, columns=[f"v{c}" for c in range(p)])
    frame["group"] = labels
    row = pg.box_m(frame, dvs=[f"v{c}" for c in range(p)], group="group").iloc[0]
    return {"kind": "boxm", "data": data.tolist(), "groups": labels, "answer": [float(row["Chi2"]), float(row["df"]), float(row["pval"])]}


def mauchly_case(rng):
    k = int(rng.integers(3, 6))
    n = int(rng.integers(k + 1, 30))
    base = rng.normal(size=(n, 1))
    data = rounded(base * rng.uniform(0, 2) + rng.normal(size=(n, k)) * rng.uniform(0.5, 2, size=k))
    spher = pg.sphericity(pd.DataFrame(data), method="mauchly")
    return {"kind": "mauchly", "data": data.tolist(), "answer": [float(spher.W), float(spher.chi2), float(spher.dof), float(spher.pval)]}


def main():
    rng = np.random.default_rng(SEED)
    makers = [density_case, hotelling_case, boxm_case, mauchly_case]
    cases = [maker(rng) for maker in makers for _ in range(CASES)]
    versions = {"scipy": "1.18.1", "numpy": "2.5.5", "pandas": "3.1.2", "pingouin": "0.7.0"}
    OUT.write_text(json.dumps({"seed": SEED, **versions, "cases": cases}) + "\n")


if __name__ == "__main__":
    main()
