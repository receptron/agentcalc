# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for CCA and NMF.

CCA: scikit-learn's CCA(n_components) fitted on the rows complete in both X and Y: coef_ (transposed),
predict at X = 0 (the intercept on raw X), predict on the kept rows, the fit's own X and Y scores (CCA keeps
them as _x_scores and _y_scores; PLSRegression publishes the same arrays as x_scores_), x_weights_,
x_loadings_, y_loadings_, and each component's canonical correlation, numpy's corrcoef of its two scores. A
case whose fit warns (Y's residual vanishing early, or the power method's bound) is drawn again.

NMF: scikit-learn's NMF(n_components, init="nndsvd", solver="cd") on the complete rows of a non-negative
table: fit_transform's W, components_ and reconstruction_err_. nndsvd's randomized SVD covers the whole space only
while min(rows, columns) <= n_components + 10, so tables stay within that; even there repeated singular
values leave their directions to the random state, so each case is fitted under two global seeds and dropped
unless both agree. A table whose nndsvd
start meets a tie between a singular pair's positive and negative sections (a symmetric table's u = -v) is
dropped too: rounding alone decides scikit-learn's pick there. A fit that runs out of sweeps is kept:
scikit-learn answers it, with a warning.

Writes tests/engine/fixtures/cca-nmf-reference.json, which tests/engine/test_ccaNmf.ts compares the engine
against. Regenerate with:
    uv run tests/tools/generate_cca_nmf_reference.py && yarn format
"""

import json
import random
import warnings
from pathlib import Path

import numpy as np
from sklearn.cross_decomposition import CCA
from sklearn.decomposition import NMF
from sklearn.decomposition._nmf import norm
from sklearn.utils.extmath import _randomized_svd

SEED = 1728
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "cca-nmf-reference.json"
CCA_CASES = 32
# Cases with three to five X columns and three Y columns fitted to three components, past two canonical deflations.
FULL_CCA_CASES = 4
NMF_CASES = 32
# randomized_svd's default oversampling: its range is the whole table while min(rows, columns) <= count + this.
OVERSAMPLES = 10
SEED_AGREEMENT = 1e-12
# Wider than the engine's tie share, so no kept case sits near the engine's line either.
TIE_MARGIN = 1e-9

rng = random.Random(SEED)
nprng = np.random.default_rng(SEED)


def correlated_block(rows, columns, source):
    """`columns` columns mixed from `source` and noise, scaled and shifted, rounded as typed data would be."""
    mixing = nprng.normal(size=(source.shape[1], columns))
    noise = nprng.normal(scale=rng.choice([0.3, 0.6, 1.0]), size=(rows, columns))
    scales = nprng.uniform(0.5, 30, size=columns)
    block = (source @ mixing + noise) * scales + nprng.uniform(-40, 40, size=columns)
    return np.round(block, rng.choice([2, 3, 4]))


def as_cells(block):
    return [[float(value) for value in row] for row in block]


def with_holes(tables):
    """A few rows given a blank or a text cell in one of the tables; the kept rows' indices."""
    height = len(tables[0])
    holes = rng.sample(range(height), rng.randint(0, max(0, height // 6)))
    for row in holes:
        cells = rng.choice(tables)
        cells[row][rng.randrange(len(cells[row]))] = rng.choice(["", "n/a"])
    return [index for index in range(height) if index not in holes]


def quiet_fit(make):
    """make()'s answer, or None when it warns or raises."""
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        try:
            return make()
        except (Warning, ValueError):
            return None


def cca_case(full=False):
    rows = rng.randint(20, 40) if full else rng.randint(8, 40)
    columns = rng.randint(3, 5) if full else rng.randint(1, 5)
    targets = 3 if full else rng.randint(1, 3)
    source = nprng.normal(size=(rows, 3 if full else rng.randint(1, 3)))
    x = correlated_block(rows, columns, source)
    y = correlated_block(rows, targets, source)
    x_cells, y_cells = as_cells(x), as_cells(y)
    kept = with_holes([x_cells, y_cells])
    count = min(len(kept), columns, targets) if full else rng.randint(1, min(len(kept), columns, targets))
    return cca_reference(x, y, x_cells, y_cells, kept, count)


def cca_reference(x, y, x_cells, y_cells, kept, count):
    """scikit-learn's CCA of the kept rows as a case, or None when the fit warns, raises or is not finite."""
    columns = x.shape[1]
    model = quiet_fit(lambda: CCA(n_components=count).fit(x[kept], y[kept]))
    if model is None or not np.all(np.isfinite(model.coef_)):
        return None
    return {
        "kind": "cca",
        "x": x_cells,
        "y": y_cells,
        "kept": kept,
        "count": count,
        "coefficients": model.coef_.T.tolist(),
        "intercept": model.predict(np.zeros((1, columns))).reshape(-1).tolist(),
        "predictions": model.predict(x[kept]).reshape(len(kept), -1).tolist(),
        "xScores": model._x_scores.tolist(),
        "yScores": model._y_scores.tolist(),
        "xWeights": model.x_weights_.tolist(),
        "xLoadings": model.x_loadings_.tolist(),
        "yLoadings": model.y_loadings_.tolist(),
        "correlations": [float(np.corrcoef(model._x_scores[:, k], model._y_scores[:, k])[0, 1]) for k in range(count)],
    }


def non_negative_table(rows, columns):
    """A low-rank non-negative product plus noise, clipped at 0, some entries zeroed, rounded."""
    rank = rng.randint(1, 4)
    product = nprng.uniform(0, 3, size=(rows, rank)) @ nprng.uniform(0, 3, size=(rank, columns))
    table = np.clip(product + nprng.normal(scale=rng.choice([0.05, 0.3, 1.0]), size=(rows, columns)), 0, None)
    table[nprng.random(size=(rows, columns)) < rng.choice([0, 0.1, 0.3])] = 0
    return np.round(table * rng.choice([1, 10, 100]), rng.choice([1, 2, 3]))


def has_section_tie(table, count):
    """Whether a singular pair after the first has section products within the margin, as nndsvd compares them."""
    np.random.seed(0)
    u, _, v = _randomized_svd(table, count, random_state=None)
    for j in range(1, count):
        x, y = u[:, j], v[j, :]
        positive = norm(np.maximum(x, 0)) * norm(np.maximum(y, 0))
        negative = norm(np.abs(np.minimum(x, 0))) * norm(np.abs(np.minimum(y, 0)))
        if abs(positive - negative) <= TIE_MARGIN * max(positive, negative):
            return True
    return False


def nmf_fit(table, count, seed):
    np.random.seed(seed)
    model = NMF(n_components=count, init="nndsvd", solver="cd")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        weights = model.fit_transform(table)
    return model, weights


def nmf_case():
    rows = rng.randint(2, 30)
    columns = rng.randint(2, 12)
    table = non_negative_table(rows, columns)
    cells = as_cells(table)
    kept = with_holes([cells])
    count = rng.randint(1, min(len(kept), columns))
    if min(len(kept), columns) > count + OVERSAMPLES or has_section_tie(table[kept], count):
        return None
    model, weights = nmf_fit(table[kept], count, 0)
    other, other_weights = nmf_fit(table[kept], count, 1)
    disagreements = [
        np.max(np.abs(weights - other_weights), initial=0),
        np.max(np.abs(model.components_ - other.components_), initial=0),
        abs(model.reconstruction_err_ - other.reconstruction_err_),
    ]
    if max(disagreements) > SEED_AGREEMENT:
        return None
    return {
        "kind": "nmf",
        "data": cells,
        "kept": kept,
        "count": count,
        "weights": weights.tolist(),
        "components": model.components_.tolist(),
        "error": float(model.reconstruction_err_),
        "sweeps": int(model.n_iter_),
    }


def drawn(make, wanted):
    cases = []
    while len(cases) < wanted:
        case = make()
        if case is not None:
            cases.append(case)
    return cases


def summation_order_case():
    """One X column whose mean numpy adds pairwise: four 2^52 and four 2^52+2 average 2^52+1, which adding from the top
    rounds to 2^52 (#59)."""
    x = np.array([[2.0**52]] * 4 + [[2.0**52 + 2]] * 4)
    y = np.array([[-1.0]] * 4 + [[1.0]] * 4)
    return cca_reference(x, y, as_cells(x), as_cells(y), list(range(len(x))), 1)


cases = drawn(cca_case, CCA_CASES) + drawn(lambda: cca_case(full=True), FULL_CCA_CASES) + drawn(nmf_case, NMF_CASES)
cases.append(summation_order_case())
OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
