# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scikit-learn==1.10.0", "statsmodels==0.15.0"]
# ///
"""Reference answers for PCA and FACTOR.ANALYSIS.

PCA: scikit-learn's PCA(n_components=k) fitted on the complete rows, divided first by each column's sample
standard deviation when standardizing (so its eigenvalues are the correlation matrix's): explained_variance_,
explained_variance_ratio_, components_ and transform. statsmodels' PCA(standardize, demean=True,
normalize=False) is kept beside it as a cross-check of the ratios and the loadings.

FACTOR.ANALYSIS: statsmodels' Factor(method="pa", smc=True).fit(maxiter=...) with a bound large enough that
the communalities settle (checked by fitting again with a larger bound), on data drawn from a factor model.
Its unrotated loadings and communalities; rotate("varimax"), and rotate_factors(..., "varimax") run to a
tight gradient tolerance; and promax(..., k=5), whose target sign(v)*|v|**4 is the power R's promax uses
(statsmodels' default k=2 makes the target the varimax loadings themselves).

Writes tests/engine/fixtures/multivariate-reference.json, which tests/engine/test_multivariate.ts compares the
engine against. Regenerate with:
    uv run tests/tools/generate_multivariate_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import numpy as np
from sklearn.decomposition import PCA as SkPCA
from statsmodels.multivariate.factor import Factor
from statsmodels.multivariate.factor_rotation import promax, rotate_factors
from statsmodels.multivariate.factor_rotation._gpa_rotation import orthomax_objective
from statsmodels.multivariate.pca import PCA as SmPCA

SEED = 1586
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "multivariate-reference.json"
PCA_CASES = 24
FACTOR_CASES = 24
FIT_BOUND = 1000
CHECK_BOUND = 5000
SETTLED = 1e-9
TIGHT = 1e-8
PROMAX_K = 5

rng = random.Random(SEED)
nprng = np.random.default_rng(SEED)


def correlated_table(rows, columns):
    mixing = nprng.normal(size=(columns, columns))
    scales = nprng.uniform(0.5, 20, size=columns)
    data = nprng.normal(size=(rows, columns)) @ mixing * scales + nprng.uniform(-50, 50, size=columns)
    return np.round(data, rng.choice([2, 3, 4]))


def with_holes(data):
    """The table as sheet cells, a few rows given a blank or a text cell; the kept rows' indices."""
    cells = [[float(value) for value in row] for row in data]
    holes = rng.sample(range(len(cells)), rng.randint(0, max(0, len(cells) // 6)))
    for row in holes:
        cells[row][rng.randrange(len(cells[row]))] = rng.choice(["", "n/a"])
    kept = [index for index in range(len(cells)) if index not in holes]
    return cells, kept


def pca_case(rows, columns, standardize, written_count):
    data = correlated_table(rows, columns)
    cells, kept = with_holes(data)
    if len(kept) < 2:
        return None
    count = rng.randint(1, min(len(kept), columns)) if written_count else None
    complete = data[kept]
    fitted_on = complete / complete.std(axis=0, ddof=1) if standardize else complete
    model = SkPCA(n_components=count).fit(fitted_on)
    statsmodels = SmPCA(complete, standardize=standardize, demean=True, normalize=False)
    every = np.asarray(statsmodels.eigenvals)
    return {
        "kind": "pca",
        "cells": cells,
        "kept": kept,
        "standardize": standardize,
        "count": count,
        "eigenvalues": model.explained_variance_.tolist(),
        "ratios": model.explained_variance_ratio_.tolist(),
        "components": model.components_.tolist(),
        "scores": model.transform(fitted_on).tolist(),
        "statsmodelsRatios": (every[:count] / every.sum()).tolist(),
        "statsmodelsLoadings": np.asarray(statsmodels.loadings)[:, :count].tolist(),
    }


def factor_data(rows, columns, factors):
    loadings = nprng.uniform(0.4, 0.85, size=(columns, factors)) * (nprng.random((columns, factors)) < 0.5)
    for column in range(columns):
        loadings[column, column % factors] = nprng.uniform(0.6, 0.85)
    loadings = loadings / np.maximum(1, np.sqrt((loadings**2).sum(axis=1, keepdims=True)) / 0.9)
    noise = np.sqrt(1 - (loadings**2).sum(axis=1))
    data = nprng.normal(size=(rows, factors)) @ loadings.T + nprng.normal(size=(rows, columns)) * noise
    return np.round(data * nprng.uniform(1, 10, size=columns), 4)


def settled_fit(data, factors):
    fit = Factor(data, factors, method="pa").fit(maxiter=FIT_BOUND)
    check = Factor(data, factors, method="pa").fit(maxiter=CHECK_BOUND)
    if np.max(np.abs(fit.communality - check.communality)) > SETTLED or np.max(fit.communality) >= 1:
        return None
    return fit


def projected_gradient(unrotated, rotation):
    """The norm of the varimax criterion's gradient projected on the orthogonal matrices, GPA's stopping rule."""
    _, gradient = orthomax_objective(L=unrotated @ rotation, gamma=1, return_gradient=True)
    full = unrotated.T @ gradient
    middle = rotation.T @ full
    return np.linalg.norm(full - rotation @ ((middle + middle.T) / 2))


def factor_case(rows, columns, factors):
    data = factor_data(rows, columns, factors)
    fit = settled_fit(data, factors)
    if fit is None:
        return None
    unrotated = np.array(fit.loadings)
    tight, rotation = rotate_factors(unrotated, "varimax", tol=TIGHT, max_tries=5000)
    if projected_gradient(unrotated, rotation) >= TIGHT:
        return None
    fit.rotate("varimax")
    default_varimax = np.array(fit.loadings)
    oblique, _ = promax(unrotated, k=PROMAX_K)
    return {
        "kind": "factor",
        "cells": data.tolist(),
        "factors": factors,
        "unrotated": unrotated.tolist(),
        "communality": np.asarray(fit.communality).tolist(),
        "varimax": tight.tolist(),
        "varimaxDefault": default_varimax.tolist(),
        "varimaxObjective": float(orthomax_objective(L=tight, gamma=1, return_gradient=False)),
        "promax": oblique.tolist(),
    }


def pca_cases():
    shapes = [(rng.randint(3, 40), rng.randint(2, 6)) for _ in range(PCA_CASES)] + [(4, 6), (6, 6)]
    cases = []
    for index, (rows, columns) in enumerate(shapes):
        standardize = index % 2 == 0
        case = pca_case(rows, columns, standardize, index % 3 != 0)
        if case is not None:
            cases.append(case)
    return cases


def factor_cases():
    cases = []
    while len(cases) < FACTOR_CASES:
        columns = rng.randint(4, 9)
        factors = rng.randint(1, min(3, columns // 2))
        case = factor_case(rng.randint(columns * 8, 300), columns, factors)
        if case is not None:
            cases.append(case)
    return cases


OUT.write_text(json.dumps({"cases": pca_cases() + factor_cases()}, indent=1) + "\n")
