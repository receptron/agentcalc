# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for PLS and MDS.

PLS: scikit-learn's PLSRegression(n_components, scale=True) fitted on the rows complete in both X and Y:
coef_ (transposed), predict at X = 0 (the intercept on raw X), predict on the kept rows, x_scores_,
y_scores_, x_weights_, x_loadings_ and y_loadings_. A case whose fit warns (Y's residual vanishing before
the last component) is drawn again.

MDS: scikit-learn's ClassicalMDS(n_components, metric="precomputed") on the Euclidean distances between
random points: embedding_ and eigenvalues_. The count stays at or below the points' dimension, where every
kept eigenvalue is clearly positive (scikit-learn answers NaN for a negative one, rounding included).

Writes tests/engine/fixtures/latent-reference.json, which tests/engine/test_latentVariables.ts compares the
engine against. Regenerate with:
    uv run tests/tools/generate_latent_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
from scipy.spatial.distance import pdist, squareform
from sklearn.cross_decomposition import PLSRegression
from sklearn.manifold import ClassicalMDS

SEED = 1728
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "latent-reference.json"
PLS_CASES = 40
MDS_CASES = 24

rng = random.Random(SEED)
nprng = np.random.default_rng(SEED)


def correlated_block(rows, columns, source):
    """`columns` columns mixed from `source` and noise, scaled and shifted, rounded as typed data would be."""
    mixing = nprng.normal(size=(source.shape[1], columns))
    noise = nprng.normal(scale=rng.choice([0.1, 0.5, 1.0]), size=(rows, columns))
    scales = nprng.uniform(0.5, 30, size=columns)
    block = (source @ mixing + noise) * scales + nprng.uniform(-40, 40, size=columns)
    return np.round(block, rng.choice([2, 3, 4]))


def as_cells(block):
    return [[float(value) for value in row] for row in block]


def with_holes(x_cells, y_cells):
    """A few rows given a blank or a text cell in X or in Y; the kept rows' indices."""
    holes = rng.sample(range(len(x_cells)), rng.randint(0, max(0, len(x_cells) // 6)))
    for row in holes:
        cells = rng.choice([x_cells, y_cells])
        cells[row][rng.randrange(len(cells[row]))] = rng.choice(["", "n/a"])
    return [index for index in range(len(x_cells)) if index not in holes]


def pls_fit(x, y, count):
    """The fitted model, or None when scikit-learn warns (an early stop) or answers a non-finite value."""
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        try:
            model = PLSRegression(n_components=count, scale=True).fit(x, y)
        except Warning:
            return None
    return model if np.all(np.isfinite(model.coef_)) else None


def pls_case():
    rows = rng.randint(4, 40)
    columns = rng.randint(1, 6)
    targets = rng.randint(1, 3)
    source = nprng.normal(size=(rows, rng.randint(1, 3)))
    x = correlated_block(rows, columns, source)
    y = correlated_block(rows, targets, source)
    x_cells, y_cells = as_cells(x), as_cells(y)
    kept = with_holes(x_cells, y_cells)
    if len(kept) < 3:
        return None
    count = rng.randint(1, min(len(kept), columns))
    model = pls_fit(x[kept], y[kept], count)
    if model is None:
        return None
    return {
        "kind": "pls",
        "x": x_cells,
        "y": y_cells,
        "kept": kept,
        "count": count,
        "coefficients": model.coef_.T.tolist(),
        "intercept": model.predict(np.zeros((1, columns))).reshape(-1).tolist(),
        "predictions": model.predict(x[kept]).reshape(len(kept), targets).tolist(),
        "xScores": model.x_scores_.tolist(),
        "yScores": model.y_scores_.tolist(),
        "xWeights": model.x_weights_.tolist(),
        "xLoadings": model.x_loadings_.tolist(),
        "yLoadings": model.y_loadings_.tolist(),
    }


def mds_case():
    size = rng.randint(3, 20)
    dimension = rng.randint(1, 4)
    points = nprng.normal(scale=rng.choice([1, 10, 100]), size=(size, dimension))
    distances = squareform(pdist(points))
    count = rng.randint(1, min(size - 1, dimension))
    model = ClassicalMDS(n_components=count, metric="precomputed")
    embedding = model.fit_transform(distances)
    if not np.all(np.isfinite(embedding)):
        return None
    return {
        "kind": "mds",
        "distances": distances.tolist(),
        "count": count,
        "embedding": embedding.tolist(),
        "eigenvalues": model.eigenvalues_.tolist(),
    }


def drawn(make, wanted):
    cases = []
    while len(cases) < wanted:
        case = make()
        if case is not None:
            cases.append(case)
    return cases


def constant_first_target_case():
    """Y's first column constant: scikit-learn starts the power method from the first column not all near 0."""
    x = np.array([[1, 2], [2, 1], [3, 4], [4, 3], [5, 7], [6, 5]], dtype=float)
    y = np.column_stack([np.full(6, 3.0), [1.5, 2.2, 3.9, 3.1, 6.2, 5.4], [0.3, -1.1, 0.8, 2.6, -0.4, 1.9]])
    model = pls_fit(x, y, 2)
    kept = list(range(6))
    return {
        "kind": "pls",
        "x": as_cells(x),
        "y": as_cells(y),
        "kept": kept,
        "count": 2,
        "coefficients": model.coef_.T.tolist(),
        "intercept": model.predict(np.zeros((1, 2))).reshape(-1).tolist(),
        "predictions": model.predict(x).tolist(),
        "xScores": model.x_scores_.tolist(),
        "yScores": model.y_scores_.tolist(),
        "xWeights": model.x_weights_.tolist(),
        "xLoadings": model.x_loadings_.tolist(),
        "yLoadings": model.y_loadings_.tolist(),
    }


cases = drawn(pls_case, PLS_CASES) + [constant_first_target_case()] + drawn(mds_case, MDS_CASES)
OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
