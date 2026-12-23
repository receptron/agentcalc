# /// script
# requires-python = ">=3.12"
# dependencies = ["scikit-learn==1.10.0", "numpy==2.5.2", "scipy==1.18.1"]
# ///
"""GAUSSIAN.MIXTURE against scikit-learn 1.10.0: writes tests/engine/fixtures/gaussian-mixture-reference.json.

Run: uv run tests/tools/generate_gaussian_mixture_reference.py, then npx prettier --write tests/engine/fixtures/gaussian-mixture-reference.json

Each case is a table of rows, k, a covariance type and a seed, fitted as GaussianMixture(n_components=k, covariance_type,
init_params="kmeans", random_state=seed) with the other settings at their defaults, on one thread. It records predict,
predict_proba, means_, covariances_ (full stacked as k blocks of d x d), weights_, bic, aic, score, converged_ and n_iter_.
An ordinary case is kept only where no step's change of the lower bound sits within MARGIN of tol and no row's two
largest probabilities sit within MARGIN of each other, so rounding cannot move the stop or a label. The named edge cases
are kept whatever their margins: duplicate rows past k's distinct rows, a k-means start that its tolerance stops before
the labels settle, rows equidistant from two k-means centres, k-means near ties that only the norm-form distances
decide, a component so remote that its log-probability is -inf, and fits stopped by a max_iter of 1 or 2 (a parameter
the formula does not offer, which the tests pass to the engine's table function). It also writes two KMeans fits from
given centres that pin how an empty cluster is placed when relocation is skipped, and one that relocates, and M-step
estimates whose digits depend on the order of the products.
"""

import json
import warnings
from pathlib import Path

import numpy as np
from sklearn.cluster import KMeans
from sklearn.mixture import GaussianMixture
from sklearn.mixture._gaussian_mixture import _estimate_gaussian_parameters
from threadpoolctl import threadpool_limits

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "gaussian-mixture-reference.json"
TOL = 1e-3
MARGIN = 1e-6
TYPES = ["full", "tied", "diag", "spherical"]


def blobs(seed, centres, per, scale):
    rng = np.random.RandomState(seed)
    return np.vstack([rng.normal(c, scale, size=(per, len(c))) for c in centres])


def has_margin(model, proba):
    changes = np.abs(np.diff(np.concatenate([[-np.inf], model.lower_bounds_])))
    near_stop = np.any(np.abs(changes[1:] - TOL) < MARGIN)
    top = np.sort(proba, axis=1)
    near_tie = proba.shape[1] > 1 and np.any(top[:, -1] - top[:, -2] < MARGIN)
    return not (near_stop or near_tie)


def fitted(name, x, k, covariance, seed, edge=False, max_iter=100):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        model = GaussianMixture(n_components=k, covariance_type=covariance, random_state=seed, max_iter=max_iter).fit(x)
    proba = model.predict_proba(x)
    if not edge and not has_margin(model, proba):
        return None
    covariances = model.covariances_
    if covariance == "full":
        covariances = covariances.reshape(-1, x.shape[1])
    elif covariance == "spherical":
        covariances = covariances.reshape(-1, 1)
    return {
        "name": name,
        "x": x.tolist(),
        "k": k,
        "covariance": covariance,
        "seed": seed,
        "labels": model.predict(x).tolist(),
        "proba": proba.tolist(),
        "means": model.means_.tolist(),
        "covariances": np.asarray(covariances).tolist(),
        "weights": model.weights_.tolist(),
        "bic": model.bic(x),
        "aic": model.aic(x),
        "score": model.score(x),
        "converged": bool(model.converged_),
        "n_iter": int(model.n_iter_),
        "max_iter": max_iter,
    }


def ordinary_cases():
    tables = [
        ("three blobs", blobs(1, [[0, 0], [5, 5], [0, 6]], 30, 1.0), 3),
        ("overlapping pair", blobs(2, [[0, 0], [1.5, 0.5]], 40, 1.0), 2),
        ("one column", blobs(3, [[-2], [3]], 25, 0.8), 2),
        ("three columns", blobs(4, [[0, 0, 0], [4, 4, 0], [0, 4, 4]], 20, [1.0, 0.5, 2.0]), 3),
        ("one component", blobs(5, [[1, 2]], 30, 1.5), 1),
        ("far from origin", blobs(6, [[1000, -500], [1004, -497]], 25, 1.0), 2),
        ("many components", blobs(7, [[0, 0], [3, 0], [0, 3], [3, 3], [6, 6]], 12, 0.6), 5),
        ("slow EM", blobs(1, [[0, 0], [1.2, 0.3], [0.2, 1.4]], 40, 1.0), 3),
    ]
    cases = []
    for name, x, k in tables:
        for covariance in TYPES:
            for seed in [0, 42]:
                case = fitted(f"{name}, {covariance}, seed {seed}", x, k, covariance, seed)
                if case:
                    cases.append(case)
    return cases


def edge_cases():
    duplicates = np.array([[0.0, 0.0]] * 4 + [[1.0, 1.0]] * 4 + [[5.0, 5.0]] * 2)
    cases = [fitted("duplicates past the distinct rows", duplicates, 4, "diag", 0, edge=True)]
    tolerance_stop = np.random.RandomState(94).normal(size=(237, 1))
    cases.append(fitted("k-means stopped by its tolerance", tolerance_stop, 2, "full", 0, edge=True))
    equidistant = np.array([[1.0], [0.0], [1.0], [0.0], [2.0], [0.0], [2.0]])
    cases += [fitted(f"k-means ties broken by the centred rows, {covariance}", equidistant, 2, covariance, 0, edge=True) for covariance in TYPES]
    near_ties = {"k-means++ candidates tied in the norm form": [0, 1, 2, 2, 3], "Lloyd's labels tied in the norm form": [0, 1, 1, 1, 2, 3]}
    cases += [fitted(name, np.array(values, dtype=float).reshape(-1, 1), 2, "full", 0, edge=True) for name, values in near_ties.items()]
    chunks = np.array([[i % 37, 17 * i % 101] for i in range(513)], dtype=float)
    cases.append(fitted("k-means++ over several chunks", chunks, 5, "full", 42, edge=True))
    cases.append(fitted("a remote component's zero share", np.array([[0.0], [1e152]]), 2, "full", 0, edge=True))
    slow = blobs(8, [[0, 0], [1.5, 0.2], [0.1, 1.5]], 60, 1.0)
    cases += [fitted(f"stopped by max_iter {cap}, {covariance}", slow, 3, covariance, 0, edge=True, max_iter=cap) for cap in [1, 2] for covariance in TYPES]
    return cases


def lloyd_edges():
    """KMeans(tol=0) from given centres: where a cluster empties while every row sits on its centre, relocation is
    skipped and the empty cluster takes the largest cluster's centre, its sum (in KMeans's centred coordinates) when it
    comes before that cluster, its mean when after; from two equal centres, the empty one takes the farthest row."""
    starts = [
        ([[2.0], [2.0], [7.0]], [[100.0], [2.0], [7.0]]),
        ([[2.0], [2.0], [7.0]], [[2.0], [7.0], [100.0]]),
        ([[0.0], [1.0], [2.0], [8.0], [20.0]], [[0.0], [0.0]]),
    ]
    edges = []
    for x, init in starts:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            model = KMeans(n_clusters=len(init), init=np.array(init), n_init=1, tol=0).fit(np.array(x))
        edges.append({"x": x, "init": init, "centers": model.cluster_centers_.tolist(), "labels": model.labels_.tolist()})
    return edges


def moment_edges():
    """M-step estimates where the order of the products decides the digits: one large value weighted below 1."""
    x = np.array([[1000002.0], [0.0]])
    resp = np.array([[0.9, 0.1], [0.0, 1.0]])
    edges = []
    for covariance in TYPES:
        _, means, covariances = _estimate_gaussian_parameters(x, resp, 1e-6, covariance)
        edges.append({"covariance": covariance, "x": x.tolist(), "resp": resp.tolist(), "means": means.tolist(), "covariances": np.asarray(covariances).reshape(-1, 1).tolist()})
    return edges


def main():
    with threadpool_limits(1):
        cases = ordinary_cases() + edge_cases()
        lloyd = lloyd_edges()
        moments = moment_edges()
    OUT.write_text(json.dumps({"cases": cases, "lloyd": lloyd, "moments": moments}) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


main()
