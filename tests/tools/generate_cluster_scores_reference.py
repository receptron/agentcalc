# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scipy==1.18.1", "scikit-learn==1.10.0"]
# ///
"""Reference answers for CLUSTER.SCORE and CLUSTER.AGREEMENT, from scikit-learn.

Writes tests/engine/fixtures/cluster-scores-reference.json, which tests/engine/test_clusterScores.ts
compares the engine against. Internal scores are sklearn.metrics' silhouette_score (with the distance
named, "minkowski:p" as metric="minkowski", p=p), silhouette_samples, calinski_harabasz_score and
davies_bouldin_score; agreement scores are adjusted_rand_score, normalized_mutual_info_score (each
average_method), mutual_info_score and homogeneity_completeness_v_measure. A case scikit-learn refuses
(one cluster, as many clusters as rows) is recorded as the engine's #DIV/0!. Cosine distances between
rows of one column, and correlation distances between rows of two, are exactly 0 or 2, and scikit-learn's
arrive with rounding that decides ties; the correlation distance between rows of one column is not a
number, which scikit-learn's silhouette turns into 0 and the engine answers #DIV/0! (as DISTANCE.MATRIX
does). Those cases are left to tests/engine/test_clusterScores.ts, which states the exact answers.
Regenerate with:  uv run tests/tools/generate_cluster_scores_reference.py
"""

import json
import random
from pathlib import Path

import numpy as np
from sklearn import metrics

SEED = 1661
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "cluster-scores-reference.json"
DISTANCES = ["euclidean", "sqeuclidean", "cityblock", "chebyshev", "cosine", "correlation", "minkowski:3", "mahalanobis"]
AVERAGES = ["arithmetic", "geometric", "min", "max"]
TEXT = ["north", "south", "east", "west", "centre"]

rng = random.Random(SEED)
cases = []


def blobs(n, width, k):
    centres = [[rng.uniform(-10, 10) for _ in range(width)] for _ in range(k)]
    labels = [rng.randrange(k) for _ in range(n)]
    rows = [[round(c + rng.gauss(0, rng.uniform(0.5, 3)), 3) for c in centres[label]] for label in labels]
    return rows, labels


def silhouette_kwargs(distance):
    if distance.startswith("minkowski:"):
        return {"metric": "minkowski", "p": float(distance.split(":")[1])}
    return {"metric": distance}


def internal(rows, labels, score, distance):
    X = np.array(rows, dtype=float)
    if not 1 < len(set(labels)) < len(rows):
        # scikit-learn's check_number_of_labels raises here.
        return "#DIV/0!"
    if score == "silhouette":
        return metrics.silhouette_score(X, labels, **silhouette_kwargs(distance))
    if score == "silhouette_samples":
        return [float(v) for v in metrics.silhouette_samples(X, labels, **silhouette_kwargs(distance))]
    if score == "calinski_harabasz":
        return metrics.calinski_harabasz_score(X, labels)
    return metrics.davies_bouldin_score(X, labels)


def add_internal(rows, labels, score, distance=None):
    expected = internal(rows, labels, score, distance or "euclidean")
    cases.append({"kind": "score", "rows": rows, "labels": labels, "score": score, "distance": distance, "expected": expected})


def agreement(truth, predicted, metric, average):
    if metric == "ari":
        return metrics.adjusted_rand_score(truth, predicted)
    if metric == "nmi":
        return metrics.normalized_mutual_info_score(truth, predicted, average_method=average)
    if metric == "mi":
        return metrics.mutual_info_score(truth, predicted)
    h, c, v = metrics.homogeneity_completeness_v_measure(truth, predicted)
    return {"homogeneity": h, "completeness": c, "v_measure": v}[metric]


def add_agreement(truth, predicted, metric, average=None):
    expected = float(agreement(truth, predicted, metric, average or "arithmetic"))
    cases.append({"kind": "agreement", "truth": truth, "predicted": predicted, "metric": metric, "average": average, "expected": expected})


# Generated blobs: every score, the silhouette under every distance.
for trial in range(12):
    n, width, k = rng.randint(6, 40), rng.randint(1, 4), rng.randint(2, 5)
    rows, labels = blobs(n, width, k)
    if trial % 3 == 1:
        labels = [TEXT[label] for label in labels]
    if trial % 4 == 2:
        labels = [-1 if rng.random() < 0.2 else label for label in labels]
    for score in ["silhouette", "silhouette_samples", "calinski_harabasz", "davies_bouldin"]:
        add_internal(rows, labels, score)
    for distance in DISTANCES:
        # numpy's cov of one column is not a matrix, so scikit-learn cannot take Mahalanobis over it.
        if distance == "mahalanobis" and (n <= width + 1 or width < 2):
            continue
        if (distance == "cosine" and width < 2) or (distance == "correlation" and width < 3):
            continue
        add_internal(rows, labels, "silhouette", distance)
    add_internal(rows, labels, "silhouette_samples", rng.choice(DISTANCES[1:4] + ["cosine"] * (width >= 2) + ["correlation"] * (width >= 3)))

# Edge cases: a singleton cluster, duplicate rows, one cluster, as many clusters as rows, coincident centroids.
add_internal([[0, 0], [0, 1], [5, 5], [5, 6], [9, 9]], [0, 0, 1, 1, 2], "silhouette_samples")
add_internal([[1, 1], [1, 1], [1, 1], [4, 4], [4, 4]], [0, 0, 0, 1, 1], "silhouette_samples")
add_internal([[1, 1], [1, 1], [1, 1], [4, 4], [4, 4]], [0, 0, 0, 1, 1], "calinski_harabasz")
add_internal([[1, 1], [1, 1], [1, 1], [4, 4], [4, 4]], [0, 0, 0, 1, 1], "davies_bouldin")
add_internal([[1, 2], [3, 1], [2, 2], [5, 0]], [7, 7, 7, 7], "silhouette")
add_internal([[1, 2], [3, 1], [2, 2], [5, 0]], [0, 1, 2, 3], "calinski_harabasz")
add_internal([[0, 0], [2, 0], [0, 2], [2, 2], [1, 1], [1, 1]], [0, 1, 1, 0, 2, 2], "davies_bouldin")
add_internal([[0, 0], [2, 0], [0, 2], [2, 2], [1, 1], [1, 3]], [0, 1, 1, 0, 2, 2], "davies_bouldin")

# Agreement: generated labellings, then the special cases scikit-learn handles apart.
for trial in range(10):
    n = rng.randint(2, 60)
    truth = [rng.randrange(rng.randint(1, 5)) for _ in range(n)]
    predicted = [label if rng.random() < 0.6 else rng.randrange(4) for label in truth]
    if trial % 3 == 0:
        predicted = [TEXT[label] for label in predicted]
    for metric in ["ari", "mi", "homogeneity", "completeness", "v_measure"]:
        add_agreement(truth, predicted, metric)
    for average in AVERAGES:
        add_agreement(truth, predicted, "nmi", average)
SPECIAL = [
    ([0, 0, 1, 1], [1, 1, 0, 0]),
    ([0, 0, 0, 0], [0, 0, 0, 0]),
    ([0, 0, 0, 0], [0, 1, 2, 3]),
    ([0, 1, 2, 3], [5, 5, 5, 5]),
    ([0, 0, 1, 1], [0, 1, 0, 1]),
    ([3], [4]),
]
for truth, predicted in SPECIAL:
    for metric in ["ari", "nmi", "mi", "homogeneity", "completeness", "v_measure"]:
        add_agreement(truth, predicted, metric)
# The issue's example shape: a long labelling against a noisy copy.
truth = [rng.randrange(3) for _ in range(199)]
add_agreement(truth, [label if rng.random() < 0.8 else rng.randrange(3) for label in truth], "ari")

OUT.write_text(json.dumps({"seed": SEED, "cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
