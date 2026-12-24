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
given centres that pin how an empty cluster is placed when relocation is skipped, and one that relocates; M-step
estimates whose digits depend on the order of the products, and two whose every step is exact but the last sum (the
spherical mean over eight columns, the tied total over eight components), where numpy's pairwise order and a plain sum
differ; and k-means++ trial distances and chunk potentials from _kmeans_plusplus_trials_dense where the norm form loses
the distance and it is computed directly, over one, four and nine columns.
"""

import json
import warnings
from functools import reduce
from pathlib import Path

import numpy as np

from sklearn.cluster import KMeans
from sklearn.cluster._k_means_common import _kmeans_plusplus_trials_dense
from sklearn.mixture import GaussianMixture
from sklearn.mixture._gaussian_mixture import _estimate_gaussian_parameters
from threadpoolctl import threadpool_limits

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "gaussian-mixture-reference.json"
TOL = 1e-3
MARGIN = 1e-6
TYPES = ["full", "tied", "diag", "spherical"]
# Responsibilities on a 2^-30 grid weight the small whole rows exactly, so only the tied total's order rounds.
DYADIC_BITS = 30
# scikit-learn's k-means++ trials sum each candidate's potential in chunks of this many rows.
CHUNK_ROWS = 256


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
    wide = lambda m: np.array([[m] + [0.0] * 7, [m] + [2.0] * 7] * 16)
    cases.append(fitted("diag's mean term summed as numpy sums a row", wide(1e5), 1, "diag", 0, edge=True))
    cases.append(fitted("spherical's mean norm summed as numpy sums a row", wide(1e8), 1, "spherical", 0, edge=True))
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


def sequential_sum(values):
    return reduce(lambda total, value: total + value, values, 0.0)


def mirrored_rows(halves):
    """Each row and then its negation, so with exact products every weighted mean is exactly 0."""
    return [row for half in halves for row in (half, [-value for value in half])]


def exact_sum_edges():
    """M-step estimates whose last sum alone separates numpy's pairwise order from a plain one."""
    spread = [1e8, 3.0, 1.0, 7.0, 1.0, 5.0, 1.0, 9.0]
    x = np.array(mirrored_rows([spread]))
    resp = np.ones((2, 1))
    _, means, spherical = _estimate_gaussian_parameters(x, resp, 1e-6, "spherical")
    diag = _estimate_gaussian_parameters(x, resp, 1e-6, "diag")[2][0]
    assert np.mean(diag) != sequential_sum(diag) / len(diag), "the spherical edge separates the orders"
    edges = [{"covariance": "spherical", "x": x.tolist(), "resp": resp.tolist(), "means": means.tolist(), "covariances": spherical.reshape(-1, 1).tolist()}]
    rng = np.random.RandomState(0)
    shares = rng.randint(1, 2**20, (4, 8)).astype(float)
    shares = np.floor(shares / shares.sum(axis=1, keepdims=True) * 2**DYADIC_BITS) / 2**DYADIC_BITS
    shares[:, -1] = 1 - shares[:, :-1].sum(axis=1)
    resp = np.repeat(shares, 2, axis=0)
    x = np.array(mirrored_rows([[1.0, 2.0], [3.0, -1.0], [2.0, 5.0], [-4.0, 1.0]]))
    nk = resp.sum(axis=0) + 10 * np.finfo(resp.dtype).eps
    assert np.sum(nk) != sequential_sum(nk), "the tied edge separates the orders"
    _, means, tied = _estimate_gaussian_parameters(x, resp, 1e-6, "tied")
    edges.append({"covariance": "tied", "x": x.tolist(), "resp": resp.tolist(), "means": means.tolist(), "covariances": tied.tolist()})
    return edges


def trial_edges():
    """k-means++ trials where the norm form cancels below its recompute threshold (the far row's products are exact in any
    order), and one whose potentials cross the 256-row chunk."""
    tables = [
        [[1e8], [1e8 + 1], [-2e8 - 1], [1e8 + 10001], [1e8 + 20001]],
        [[1e8, 3.0, 0.0, 0.0], [1e8 + 1, 3.0, 0.0, 0.0], [-2e8 - 1, -6.0, 0.0, 0.0]],
        [[1e8, 0.5, 3.0, 0.5, 7.0, 0.25, 1.0, 2.0, 1.0], [1e8 + 1, 0.0, 3.0, 0.5, 7.0, 0.0, 1.0, 2.0, 1.0], [-2e8, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]],
        [[0.0]] + [[1.0]] * 256,
    ]
    edges = []
    for rows in tables:
        x = np.array(rows)
        norms = np.einsum("ij,ij->i", x, x)
        closest = np.full(len(rows), np.inf)
        distances = np.zeros((1, len(rows)))
        chunks = np.zeros((1, -(-len(rows) // CHUNK_ROWS)))
        _kmeans_plusplus_trials_dense(x, norms, np.ones(len(rows)), x[[0]], norms[[0]], closest, distances, chunks, 1)
        edges.append({"x": rows, "norms": norms.tolist(), "candidate": 0, "distances": distances[0].tolist(), "chunks": chunks[0].tolist()})
    return edges


def main():
    with threadpool_limits(1):
        cases = ordinary_cases() + edge_cases()
        lloyd = lloyd_edges()
        moments = moment_edges() + exact_sum_edges()
        trials = trial_edges()
    OUT.write_text(json.dumps({"cases": cases, "lloyd": lloyd, "moments": moments, "trials": trials}) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


main()
