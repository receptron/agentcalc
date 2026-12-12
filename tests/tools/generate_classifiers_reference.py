# /// script
# requires-python = ">=3.12"
# dependencies = ["scikit-learn==1.10.0", "numpy==2.5.2", "scipy==1.18.1"]
# ///
"""LDA, QDA, NAIVEBAYES, KNN and KNN.REGRESS against scikit-learn 1.10.0: writes
tests/engine/fixtures/classifiers-reference.json.

Run: uv run tests/tools/generate_classifiers_reference.py

Each case is a training set (x rows and a label each) and new points, with scikit-learn's predictions,
probabilities and (LDA) transform. Generated sets are Gaussian blobs of two to four classes in one to four
features. KNN cases keep only new points whose k-th and (k+1)-th neighbour distances differ, so the neighbour
set does not depend on a tie order; classifier cases keep only points whose largest probability is not tied.
Named cases pin the edges: what scikit-learn raises (\"error\": the exception's class), zero distances and ties.
"""

import json
import warnings
from pathlib import Path

import numpy as np
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis, QuadraticDiscriminantAnalysis
from sklearn.naive_bayes import GaussianNB
from sklearn.neighbors import KNeighborsClassifier, KNeighborsRegressor

SEED = 20261213
SETS = 24
NEW_POINTS = 8
GAP = 1e-9
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "classifiers-reference.json"

rng = np.random.default_rng(SEED)


def blobs():
    classes = int(rng.integers(2, 5))
    features = int(rng.integers(1, 5))
    centres = rng.normal(scale=2.5, size=(classes, features))
    sizes = rng.integers(features + 2, features + 9, size=classes)
    x = np.vstack([centres[k] + rng.normal(scale=rng.uniform(0.5, 1.5), size=(n, features)) for k, n in enumerate(sizes)])
    y = np.concatenate([np.full(n, (k + 1) * 10) for k, n in enumerate(sizes)])
    order = rng.permutation(len(y))
    x = np.round(x[order], 3)
    new = np.round(rng.normal(scale=3, size=(NEW_POINTS, features)), 3)
    return x, y[order], new


def untied(proba):
    top = np.sort(proba, axis=1)
    return top[:, -1] - top[:, -2] > GAP if proba.shape[1] > 1 else np.ones(len(proba), bool)


def neighbours_untied(x, new, k):
    if k >= len(x):
        return np.ones(len(new), bool)
    d = np.sort(np.sqrt(((new[:, None, :] - x[None, :, :]) ** 2).sum(-1)), axis=1)
    return d[:, k] - d[:, k - 1] > GAP


def model_case(name, model, x, y, new, extra=None):
    model.fit(x, y)
    proba = model.predict_proba(new)
    keep = untied(proba)
    case = {"function": name, "x": x.tolist(), "y": y.tolist(), "new": new[keep].tolist()}
    case.update(classes=model.classes_.tolist(), predict=model.predict(new[keep]).tolist(), proba=proba[keep].tolist())
    case.update(extra or {})
    return case, model, keep


def lda_case(x, y, new):
    case, model, keep = model_case("LDA", LinearDiscriminantAnalysis(solver="svd"), x, y, new)
    case["transform"] = model.transform(new[keep]).tolist()
    return case


def qda_case(x, y, new):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return model_case("QDA", QuadraticDiscriminantAnalysis(), x, y, new)[0]


def knn_cases(x, y, new):
    found = []
    for weights in ("uniform", "distance"):
        k = int(rng.integers(1, min(8, len(x)) + 1))
        mask = neighbours_untied(x, new, k)
        kept = new[mask]
        model = KNeighborsClassifier(n_neighbors=k, weights=weights).fit(x, y)
        proba = model.predict_proba(kept)
        tie_free = untied(proba)
        found.append(
            {
                "function": "KNN",
                "k": k,
                "weights": weights,
                "x": x.tolist(),
                "y": y.tolist(),
                "new": kept[tie_free].tolist(),
                "classes": model.classes_.tolist(),
                "predict": model.predict(kept[tie_free]).tolist(),
                "proba": proba[tie_free].tolist(),
            }
        )
        target = x[:, 0] * 2 + np.sin(x.sum(axis=1)) + y / 10
        regressor = KNeighborsRegressor(n_neighbors=k, weights=weights).fit(x, target)
        found.append(
            {
                "function": "KNN.REGRESS",
                "k": k,
                "weights": weights,
                "x": x.tolist(),
                "y": target.tolist(),
                "new": kept.tolist(),
                "predict": regressor.predict(kept).tolist(),
            }
        )
    return found


def generated():
    cases = []
    for _ in range(SETS):
        x, y, new = blobs()
        cases.append(lda_case(x, y, new))
        cases.append(qda_case(x, y, new))
        cases.append(model_case("NAIVEBAYES", GaussianNB(), x, y, new)[0])
        cases.extend(knn_cases(x, y, new))
    return cases


MODELS = {
    "LDA": lambda extra: LinearDiscriminantAnalysis(solver="svd"),
    "QDA": lambda extra: QuadraticDiscriminantAnalysis(),
    "NAIVEBAYES": lambda extra: GaussianNB(),
    "KNN": lambda extra: KNeighborsClassifier(n_neighbors=extra["k"], weights=extra["weights"]),
    "KNN.REGRESS": lambda extra: KNeighborsRegressor(n_neighbors=extra["k"], weights=extra["weights"]),
}


def named_case(name, function, x, y, new, **extra):
    """A hand-made case: scikit-learn's answers, or the exception it raises, or "nonfinite" for a NaN or inf answer."""
    case = {"name": name, "function": function, "x": x, "y": y, "new": new, **extra}
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            model = MODELS[function](extra).fit(np.array(x, float), np.array(y, dtype=object if isinstance(y[0], str) else float))
            predict = model.predict(np.array(new, float))
            proba = None if function == "KNN.REGRESS" else model.predict_proba(np.array(new, float))
    except Exception as error:  # noqa: BLE001 -- the exception's class is the expected answer
        return {**case, "error": type(error).__name__}
    numbers = predict if function == "KNN.REGRESS" else proba
    if not np.all(np.isfinite(numbers)):
        return {**case, "error": "nonfinite"}
    if function == "KNN.REGRESS":
        return {**case, "predict": predict.tolist()}
    found = {**case, "classes": model.classes_.tolist(), "predict": predict.tolist(), "proba": proba.tolist()}
    return {**found, "transform": model.transform(np.array(new, float)).tolist()} if function == "LDA" else found


COLLINEAR = [[2 * k + dx, 2 * k + dy] for k in range(3) for dx, dy in ((-0.5, 0), (0.5, 0), (0, 0.5), (0, -0.5))]
TWO = [[0, 0], [1, 0], [0, 1], [5, 5], [6, 5], [5, 6]]


def named():
    return [
        named_case("QDA, a class with no more rows than features", "QDA", [[0, 0], [1, 1], [5, 5], [6, 5], [5, 6]], [1, 1, 2, 2, 2], [[1, 1]]),
        named_case("QDA, a class of one row", "QDA", [[0], [5], [6], [7]], [1, 2, 2, 2], [[1]]),
        named_case("QDA, collinear rows in a class", "QDA", [[0, 0], [1, 1], [2, 2], [5, 5], [6, 5], [5, 6]], [1, 1, 1, 2, 2, 2], [[1, 1]]),
        named_case("LDA, as many rows as classes", "LDA", [[0], [1]], [1, 2], [[0.5]]),
        named_case("LDA, a constant feature", "LDA", [[0, 3], [1, 3], [2, 3], [5, 3], [6, 3], [7, 3]], [1, 1, 1, 2, 2, 2], [[1, 3], [4, 3]]),
        named_case("LDA, collinear class means (one direction)", "LDA", COLLINEAR, [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3], [[1, 1.5], [3, 2]]),
        named_case("LDA, no direction between the classes", "LDA", [[0, 0], [0, 1], [2, 0], [2, 1], [4, 0], [4, 1]], [1, 1, 2, 2, 3, 3], [[1, 0.5]]),
        named_case("LDA, text labels", "LDA", TWO, ["b", "b", "b", "a", "a", "a"], [[1, 1], [4, 4]]),
        named_case("NAIVEBAYES, every feature constant", "NAIVEBAYES", [[1], [1], [1], [1]], [1, 1, 2, 2], [[1]]),
        named_case("NAIVEBAYES, text labels", "NAIVEBAYES", TWO, ["y", "y", "y", "x", "x", "x"], [[1, 1], [4, 4]]),
        named_case("KNN, k above the rows", "KNN", TWO, [1, 1, 1, 2, 2, 2], [[1, 1]], k=7, weights="uniform"),
        named_case("KNN, a vote tie goes to the first class", "KNN", [[0], [3]], [2, 1], [[1]], k=2, weights="uniform"),
        named_case("KNN, distance weights at an exact match", "KNN", [[0], [0], [1], [2]], [1, 2, 2, 2], [[0], [0.5]], k=3, weights="distance"),
        named_case("KNN.REGRESS, distance weights at an exact match", "KNN.REGRESS", [[0], [0], [1], [2]], [1, 2, 5, 9], [[0], [0.5]], k=3, weights="distance"),
        named_case("KNN.REGRESS, k equal to the rows", "KNN.REGRESS", [[0], [1], [2]], [1, 2, 6], [[10]], k=3, weights="uniform"),
    ]


def main():
    cases = named() + generated()
    payload = {"source": "scikit-learn 1.10.0, numpy 2.5.2, scipy 1.18.1", "seed": SEED, "cases": cases}
    OUT.write_text(json.dumps(payload, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


main()
