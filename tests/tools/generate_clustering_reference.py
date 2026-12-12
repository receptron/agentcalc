# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for DISTANCE.MATRIX, MAHALANOBIS, KMEANS, LINKAGE, CLUSTERS and DBSCAN.

DISTANCE.MATRIX: scipy's squareform(pdist(a, metric)) and cdist(a, b, metric), Mahalanobis given VI as the
inverse sample covariance of a (or of a and b stacked). MAHALANOBIS: scipy's mahalanobis(row, mean, VI) for
each row. KMEANS: scikit-learn's KMeans(n_init=1, tol=0, algorithm="lloyd"), from given centres and from
k-means++ with random_state=seed. LINKAGE: scipy's linkage on the observations (ward, centroid and median)
or on pdist(data, metric). CLUSTERS: fcluster(Z, n, "maxclust") for every n. DBSCAN: scikit-learn's DBSCAN.
The data are continuous draws, so no two distances tie.

Writes tests/engine/fixtures/clustering-reference.json, which tests/engine/test_clustering.ts compares the
engine against. Regenerate with:
    uv run tests/tools/generate_clustering_reference.py && yarn format
"""

import json
import random
from pathlib import Path

import numpy as np
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.spatial.distance import cdist, mahalanobis, pdist, squareform
from sklearn.cluster import DBSCAN, KMeans

SEED = 1587
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "clustering-reference.json"
METRICS = ["euclidean", "sqeuclidean", "cityblock", "chebyshev", "cosine", "correlation", "minkowski:3", "mahalanobis"]
METHODS = ["single", "complete", "average", "weighted", "ward", "centroid", "median"]
EUCLIDEAN_ONLY = {"ward", "centroid", "median"}
CASES_PER_KIND = 16

rng = random.Random(SEED)
nprng = np.random.default_rng(SEED)


def table(rows, columns):
    return [[round(float(value), 6) for value in row] for row in nprng.normal(size=(rows, columns)) * 3]


def blobs(rows, columns, centres):
    middles = nprng.normal(size=(centres, columns)) * 6
    picks = nprng.integers(0, centres, size=rows)
    return [[round(float(value), 6) for value in middles[pick] + nprng.normal(size=columns)] for pick in picks]


def scipy_metric(metric, stacked):
    if metric.startswith("minkowski:"):
        return {"metric": "minkowski", "p": float(metric.split(":")[1])}
    if metric == "mahalanobis":
        return {"metric": "mahalanobis", "VI": np.linalg.inv(np.cov(np.array(stacked), rowvar=False))}
    return {"metric": metric}


def distance_case(index):
    metric = METRICS[index % len(METRICS)]
    columns = rng.randint(2, 4)
    a = table(rng.randint(columns + 2, 12), columns)
    b = table(rng.randint(1, 6), columns) if index % 2 else None
    options = scipy_metric(metric, a + (b or []))
    answer = cdist(a, b, **options) if b else squareform(pdist(a, **options))
    return {"kind": "distance", "metric": metric, "a": a, "b": b, "expected": answer.tolist()}


def mahalanobis_case(_index):
    columns = rng.randint(1, 4)
    data = table(rng.randint(columns + 2, 30), columns)
    x = table(rng.randint(1, 8), columns)
    weights = np.linalg.inv(np.atleast_2d(np.cov(np.array(data), rowvar=False)))
    centre = np.mean(np.array(data), axis=0)
    return {"kind": "mahalanobis", "x": x, "data": data, "expected": [mahalanobis(row, centre, weights) for row in x]}


def kmeans_fit(data, count, init, seed):
    model = KMeans(n_clusters=count, init=init, n_init=1, tol=0, algorithm="lloyd", random_state=seed).fit(np.array(data))
    return {"labels": model.labels_.tolist(), "centers": model.cluster_centers_.tolist(), "inertia": float(model.inertia_)}


def kmeans_case(index):
    count = rng.randint(1, 5)
    data = blobs(rng.randint(count + 3, 60), rng.randint(1, 4), count + rng.randint(0, 2))
    seeded = index % 2 == 0
    init = None if seeded else [data[row] for row in rng.sample(range(len(data)), count)]
    seed = rng.randint(0, 2**32 - 1) if seeded else None
    fit = kmeans_fit(data, count, "k-means++" if seeded else np.array(init), seed)
    return {"kind": "kmeans", "data": data, "count": count, "seed": seed, "init": init, **fit}


def linkage_case(index):
    method = METHODS[index % len(METHODS)]
    metric = "euclidean" if method in EUCLIDEAN_ONLY or index % 3 == 0 else METRICS[rng.randint(1, 6)]
    # Two columns give every correlation distance 0 or 2, so ties; one column leaves cosine undefined.
    columns = rng.randint(1, 4) if metric == "euclidean" else rng.randint(3 if metric == "correlation" else 2, 4)
    data = table(rng.randint(columns + 2 if metric == "mahalanobis" else 2, 25), columns)
    observations = np.array(data)
    if method in EUCLIDEAN_ONLY:
        tree = linkage(observations, method=method)
    else:
        tree = linkage(pdist(observations, **scipy_metric(metric, data)), method=method)
    flat = [fcluster(tree, count, "maxclust").tolist() for count in range(1, len(data) + 1)]
    return {"kind": "linkage", "method": method, "metric": metric, "data": data, "expected": tree.tolist(), "clusters": flat}


def dbscan_case(index):
    data = blobs(rng.randint(5, 80), rng.randint(1, 3), rng.randint(1, 4))
    metric = ["euclidean", "cityblock", "chebyshev"][index % 3]
    eps = round(rng.uniform(0.5, 3), 3)
    min_samples = rng.randint(1, 8)
    labels = DBSCAN(eps=eps, min_samples=min_samples, metric=metric).fit(np.array(data)).labels_.tolist()
    return {"kind": "dbscan", "data": data, "eps": eps, "minSamples": min_samples, "metric": metric, "expected": labels}


KINDS = [distance_case, mahalanobis_case, kmeans_case, linkage_case, dbscan_case]
cases = [kind(index) for kind in KINDS for index in range(CASES_PER_KIND * (2 if kind is linkage_case else 1))]
OUT.write_text(json.dumps({"cases": cases}) + "\n")
