# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scikit-learn==1.10.0", "statsmodels==0.15.0"]
# ///
"""Reference answers for RIDGE, LASSO, ELASTICNET, ELASTICNET.PATH and ELASTICNET.CV.

RIDGE: scikit-learn's Ridge. LASSO and ELASTICNET: Lasso and ElasticNet run to a tight duality gap
(tol=1e-12) with a large iteration bound. With standardize, each is fitted on StandardScaler's columns and
the coefficients are divided back by its scale_, the intercept put through the means. Beside each,
statsmodels' OLS.fit_regularized(method="elastic_net") on the centred (and scaled) data: the same objective
for the elastic net, and alpha / n with L1_wt=0 for ridge. ELASTICNET.PATH: scikit-learn's _alpha_grid and an
ElasticNet at each alpha. ELASTICNET.CV: ElasticNetCV(alphas=100, cv=KFold(folds, shuffle=True,
random_state=seed)).alpha_ and its mse_path_.

Writes tests/engine/fixtures/penalized-reference.json, which tests/engine/test_penalized.ts compares the
engine against. Regenerate with:
    uv run tests/tools/generate_penalized_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
from sklearn.exceptions import ConvergenceWarning
from sklearn.linear_model import ElasticNet, ElasticNetCV, Ridge
from sklearn.linear_model._coordinate_descent import _alpha_grid
from sklearn.model_selection import KFold
from sklearn.preprocessing import StandardScaler
from statsmodels.regression.linear_model import OLS

SEED = 1589
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "penalized-reference.json"
TOL = 1e-12
MAX_ITER = 1_000_000
FIT_CASES = 30
PATH_CASES = 6
CV_CASES = 8

rng = random.Random(SEED)
nprng = np.random.default_rng(SEED)
warnings.simplefilter("ignore", ConvergenceWarning)


def design(rows, columns, constant_column=False):
    base = nprng.normal(size=(rows, columns))
    mixed = base @ (np.eye(columns) + 0.6 * nprng.normal(size=(columns, columns)))
    x = np.round(mixed * nprng.uniform(0.5, 20, size=columns) + nprng.normal(size=columns) * 5, 4)
    if constant_column:
        x[:, rng.randrange(columns)] = 3.5
    truth = nprng.normal(size=columns) * (nprng.uniform(size=columns) < 0.6)
    y = np.round(x @ truth + 2 + nprng.normal(size=rows) * 3, 4)
    return x, y


def scaled(x, standardize):
    if not standardize:
        return x, np.zeros(x.shape[1]), np.ones(x.shape[1])
    scaler = StandardScaler().fit(x)
    return scaler.transform(x), scaler.mean_, scaler.scale_


def fit_model(kind, alpha, l1_ratio):
    if kind == "ridge":
        return Ridge(alpha=alpha, solver="cholesky")
    return ElasticNet(alpha=alpha, l1_ratio=l1_ratio, tol=TOL, max_iter=MAX_ITER)


def objective(z, y, weights, alpha, l1_ratio, kind):
    zc, yc = z - z.mean(axis=0), y - y.mean()
    rss = float(np.sum((yc - zc @ weights) ** 2))
    if kind == "ridge":
        return rss + alpha * float(weights @ weights)
    return rss / (2 * len(y)) + alpha * l1_ratio * float(np.abs(weights).sum()) + alpha * (1 - l1_ratio) / 2 * float(weights @ weights)


def statsmodels_weights(z, y, alpha, l1_ratio, kind):
    zc, yc = z - z.mean(axis=0), y - y.mean()
    if kind == "ridge":
        return OLS(yc, zc).fit_regularized(method="elastic_net", alpha=alpha / len(y), L1_wt=0.0).params.tolist()
    return OLS(yc, zc).fit_regularized(method="elastic_net", alpha=alpha, L1_wt=l1_ratio, cnvrg_tol=1e-14, maxiter=10_000).params.tolist()


def fit_case(index):
    kind = ["ridge", "lasso", "enet"][index % 3]
    wide = kind != "ridge" and index % 5 == 4
    columns = rng.randint(2, 6) if not wide else rng.randint(8, 12)
    rows = rng.randint(columns + 3, 50) if not wide else rng.randint(5, columns - 1)
    standardize = index % 2 == 0
    x, y = design(rows, columns, constant_column=standardize and index % 4 == 0)
    l1_ratio = {"ridge": None, "lasso": 1.0, "enet": round(rng.uniform(0.05, 0.95), 3)}[kind]
    alpha = round(10 ** rng.uniform(-2, 1.5 if kind == "ridge" else 0.5), 4)
    z, means, scales = scaled(x, standardize)
    model = fit_model(kind, alpha, l1_ratio).fit(z, y)
    coefficients = model.coef_ / scales
    intercept = float(model.intercept_ - (means @ coefficients if standardize else 0))
    return {
        "kind": kind, "x": x.tolist(), "y": y.tolist(), "alpha": alpha, "l1Ratio": l1_ratio, "standardize": standardize,
        "intercept": intercept, "coefficients": coefficients.tolist(), "r2": float(model.score(z, y)),
        "objective": objective(z, y, model.coef_, alpha, l1_ratio, kind),
        "statsmodelsWeights": statsmodels_weights(z, y, alpha, l1_ratio, kind), "scales": scales.tolist(), "unique": not wide,
    }


def path_case(index):
    columns = rng.randint(2, 6)
    x, y = design(rng.randint(columns + 5, 60), columns)
    l1_ratio = [1.0, 0.5, 0.2][index % 3]
    count = [100, 12, 1][index % 3]
    alphas = _alpha_grid(x, y, l1_ratio=l1_ratio, fit_intercept=True, n_alphas=count)
    fits = [ElasticNet(alpha=a, l1_ratio=l1_ratio, tol=TOL, max_iter=MAX_ITER).fit(x, y) for a in alphas]
    rows = [[float(a), float(f.intercept_), *f.coef_.tolist()] for a, f in zip(alphas, fits)]
    return {"kind": "path", "x": x.tolist(), "y": y.tolist(), "l1Ratio": l1_ratio, "count": count, "rows": rows}


def cv_case(index):
    columns = rng.randint(2, 5)
    x, y = design(rng.randint(15, 60), columns)
    l1_ratio = [1.0, 0.5, 0.8, 0.3][index % 4]
    folds = [5, 3, 4, 10][index % 4]
    seed = rng.randint(0, 2**32 - 1)
    model = ElasticNetCV(l1_ratio=l1_ratio, alphas=100, cv=KFold(folds, shuffle=True, random_state=seed), tol=TOL, max_iter=MAX_ITER).fit(x, y)
    means = model.mse_path_.mean(axis=1)
    return {"kind": "cv", "x": x.tolist(), "y": y.tolist(), "l1Ratio": l1_ratio, "folds": folds, "seed": seed,
            "alpha": float(model.alpha_), "alphas": model.alphas_.tolist(), "meanErrors": means.tolist()}


cases = [fit_case(i) for i in range(FIT_CASES)] + [path_case(i) for i in range(PATH_CASES)] + [cv_case(i) for i in range(CV_CASES)]
OUT.write_text(json.dumps({"cases": cases}) + "\n")
