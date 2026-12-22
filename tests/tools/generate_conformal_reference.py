# /// script
# requires-python = ">=3.12,!=3.14.1"
# dependencies = ["mapie==1.6.0", "numpy==2.5.5", "scikit-learn==1.10.0"]
# ///
"""Reference answers for CONFORMAL.INTERVAL and CONFORMAL.SET from MAPIE 1.6.0 itself, over predictions drawn from
a fixed seed. The models are prefit stand-ins that answer the drawn predictions for row indices, so MAPIE sees
exactly the calibration and new predictions the engine is given.

- "split": SplitConformalRegressor(prefit=True), conformity score "absolute".
- "cqr" / "cqr-symmetric": ConformalizedQuantileRegressor(prefit=True) with a lower, upper and median model,
  predict_interval(symmetric_correction=False / True).
- CONFORMAL.SET: SplitConformalClassifier(prefit=True), conformity score "lac", predict_set.

Writes tests/engine/fixtures/conformal-reference.json, which tests/engine/test_conformalReference.ts compares the
engine against.
Regenerate with:  uv run tests/tools/generate_conformal_reference.py && yarn format
"""

import json
from pathlib import Path

import numpy as np
from mapie.classification import SplitConformalClassifier
from mapie.regression import ConformalizedQuantileRegressor, SplitConformalRegressor
from sklearn.base import BaseEstimator, ClassifierMixin, RegressorMixin

SEED = 394
CASES = 24
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "conformal-reference.json"
ALPHAS = [0.05, 0.1, 0.2, 0.3]
CLASS_COUNTS = [2, 3, 4]
# Small calibration sets around MAPIE's refusal n < max(1/α, 1/(1 − α)) (α/2 too for the default CQR), and rows of
# class probabilities around its 1e-5 tolerance on summing to 1. A refused case is recorded as "refused".
EDGE_SEED = 3940
EDGE_SIZES = [3, 4, 5, 9, 10]
EDGE_ALPHAS = [0.2, 0.25, 0.5, 0.8]
SUM_OFFSETS = [0.0, 9e-6, 1.1e-5, -1.1e-5]
# Rows of ten classes whose NumPy (pairwise) sum lands either side of the tolerance where a left-to-right sum does not.
LAST_CLASS = [0.10001, 0.100009]


class Lookup(RegressorMixin, BaseEstimator):
    """A fitted regressor answering a stored prediction for each row index in X."""

    def __init__(self, table=None):
        self.table = table

    def fit(self, X, y=None):
        return self

    def predict(self, X):
        return np.asarray(self.table)[np.asarray(X, dtype=int).ravel()]


class LookupClassifier(ClassifierMixin, BaseEstimator):
    """A fitted classifier answering stored class probabilities for each row index in X."""

    def __init__(self, table=None, classes=None):
        self.table = table
        self.classes = classes

    def fit(self, X, y=None):
        return self

    @property
    def classes_(self):
        return np.asarray(self.classes)

    def predict_proba(self, X):
        return np.asarray(self.table)[np.asarray(X, dtype=int).ravel()]

    def predict(self, X):
        return self.classes_[np.argmax(self.predict_proba(X), axis=1)]


def rows(count):
    return np.arange(count).reshape(-1, 1)


def answered(case, key, answer):
    """The case with MAPIE's answer under key, or marked refused when MAPIE raises for its inputs."""
    try:
        return {**case, key: answer()}
    except (ValueError, AssertionError):
        return {**case, "refused": True}


def split_case(rng, n, m, alpha):
    actual = rng.normal(10, 3, n)
    predicted = actual + rng.normal(0, 1.5, n)
    fresh = rng.normal(10, 3, m)
    model = Lookup(np.concatenate([predicted, fresh]))

    def bounds():
        conformal = SplitConformalRegressor(model, confidence_level=1 - alpha, prefit=True)
        conformal.conformalize(rows(n), actual)
        return conformal.predict_interval(np.arange(n, n + m).reshape(-1, 1))[1][:, :, 0].tolist()

    case = {"kind": "interval", "method": "split", "alpha": alpha, "actual": actual.tolist(), "calibration": predicted.tolist(),
            "fresh": fresh.tolist()}
    return answered(case, "bounds", bounds)


def quantile_case(rng, n, m, alpha, symmetric):
    actual = rng.normal(10, 3, n)
    centre = np.concatenate([actual + rng.normal(0, 1, n), rng.normal(10, 3, m)])
    lower = centre - rng.uniform(0.5, 3, n + m)
    upper = centre + rng.uniform(0.5, 3, n + m)
    models = [Lookup(lower), Lookup(upper), Lookup(centre)]

    def bounds():
        conformal = ConformalizedQuantileRegressor(models, confidence_level=1 - alpha, prefit=True)
        conformal.conformalize(rows(n), actual)
        fresh_rows = np.arange(n, n + m).reshape(-1, 1)
        return conformal.predict_interval(fresh_rows, symmetric_correction=symmetric)[1][:, :, 0].tolist()

    pairs = np.column_stack([lower, upper])
    case = {"kind": "interval", "method": "cqr-symmetric" if symmetric else "cqr", "alpha": alpha, "actual": actual.tolist(),
            "calibration": pairs[:n].tolist(), "fresh": pairs[n:].tolist()}
    return answered(case, "bounds", bounds)


def set_case(rng, n, m, alpha, classes, offset=0.0):
    probabilities = rng.dirichlet(np.ones(classes), n + m)
    labels = np.array([rng.choice(classes, p=row) for row in probabilities[:n]])
    probabilities[-1, 0] += offset
    model = LookupClassifier(probabilities, list(range(classes)))

    def sets():
        conformal = SplitConformalClassifier(model, confidence_level=1 - alpha, conformity_score="lac", prefit=True)
        conformal.conformalize(rows(n), labels)
        return conformal.predict_set(np.arange(n, n + m).reshape(-1, 1))[1][:, :, 0].astype(bool).tolist()

    case = {"kind": "set", "alpha": alpha, "labels": (labels + 1).tolist(), "calibration": probabilities[:n].tolist(),
            "fresh": probabilities[n:].tolist()}
    return answered(case, "sets", sets)


def fixed_set_case(calibration, labels, fresh, alpha):
    probabilities = np.vstack([calibration, fresh])
    model = LookupClassifier(probabilities, list(range(probabilities.shape[1])))
    n = len(labels)

    def sets():
        conformal = SplitConformalClassifier(model, confidence_level=1 - alpha, conformity_score="lac", prefit=True)
        conformal.conformalize(rows(n), np.asarray(labels))
        return conformal.predict_set(np.arange(n, len(probabilities)).reshape(-1, 1))[1][:, :, 0].astype(bool).tolist()

    case = {"kind": "set", "alpha": alpha, "labels": [label + 1 for label in labels], "calibration": calibration.tolist(),
            "fresh": fresh.tolist()}
    return answered(case, "sets", sets)


def fixed_split_case(actual, predicted, fresh, alpha):
    model = Lookup(np.concatenate([predicted, fresh]))
    n, m = len(actual), len(fresh)

    def bounds():
        conformal = SplitConformalRegressor(model, confidence_level=1 - alpha, prefit=True)
        conformal.conformalize(rows(n), actual)
        return conformal.predict_interval(np.arange(n, n + m).reshape(-1, 1))[1][:, :, 0].tolist()

    case = {"kind": "interval", "method": "split", "alpha": alpha, "actual": actual.tolist(), "calibration": predicted.tolist(),
            "fresh": fresh.tolist()}
    return answered(case, "bounds", bounds)


def fixed_quantile_case(actual, pairs, alpha, symmetric):
    models = [Lookup(pairs[:, 0]), Lookup(pairs[:, 1]), Lookup(pairs.mean(axis=1))]
    n = len(actual)

    def bounds():
        conformal = ConformalizedQuantileRegressor(models, confidence_level=1 - alpha, prefit=True)
        conformal.conformalize(rows(n), actual)
        fresh_rows = np.arange(n, len(pairs)).reshape(-1, 1)
        return conformal.predict_interval(fresh_rows, symmetric_correction=symmetric)[1][:, :, 0].tolist()

    case = {"kind": "interval", "method": "cqr-symmetric" if symmetric else "cqr", "alpha": alpha, "actual": actual.tolist(),
            "calibration": pairs[:n].tolist(), "fresh": pairs[n:].tolist()}
    return answered(case, "bounds", bounds)


def cancellation_cases():
    """Residuals that round away against huge predictions: MAPIE's consistency check refuses split there, and CQR
    takes the rounded corrections as they are."""
    split = [fixed_split_case(np.array(actual), np.array(predicted), np.array([predicted[0]]), 0.5)
             for actual, predicted in [([-1.0, -1.0], [1e17, 1e17]), ([1e9 + 0.1, 1e9 + 0.3], [1e9, 1e9]),
                                       ([0.0, 1e-8], [0.0, 1e17]), ([0.0, 1.1e-8], [0.0, 1e17])]]
    bands = np.array([[1e17, 2e17]] * 5)
    return split + [fixed_quantile_case(np.full(4, -1.0), bands, 0.5, symmetric) for symmetric in (False, True)]


def pairwise_sum_cases():
    calibration = np.full((20, 10), 0.1)
    labels = [at % 10 for at in range(20)]
    return [fixed_set_case(calibration, labels, np.array([[0.1] * 9 + [last]]), 0.5) for last in LAST_CLASS]


def edge_cases():
    rng = np.random.default_rng(EDGE_SEED)
    cases = []
    for n in EDGE_SIZES:
        for alpha in EDGE_ALPHAS:
            cases += [split_case(rng, n, 2, alpha), quantile_case(rng, n, 2, alpha, symmetric=False),
                      quantile_case(rng, n, 2, alpha, symmetric=True), set_case(rng, n, 2, alpha, 3)]
    return cases + [set_case(rng, 20, 2, 0.2, 3, offset) for offset in SUM_OFFSETS] + pairwise_sum_cases() + cancellation_cases()


def main():
    rng = np.random.default_rng(SEED)
    intervals, sets = [], []
    for index in range(CASES):
        n, m, alpha = int(rng.integers(50, 150)), int(rng.integers(3, 12)), ALPHAS[index % len(ALPHAS)]
        intervals.append(split_case(rng, n, m, alpha))
        intervals.append(quantile_case(rng, n, m, alpha, symmetric=index % 2 == 1))
        sets.append(set_case(rng, n, m, alpha, CLASS_COUNTS[index % len(CLASS_COUNTS)]))
    OUT.write_text(json.dumps({"cases": intervals + sets + edge_cases()}, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
