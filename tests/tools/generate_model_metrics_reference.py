# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scikit-learn==1.9.0"]
# ///
"""Reference answers for CONFUSION.MATRIX, CLASSIFICATION.SCORE, ROC.AUC and REGRESSION.SCORE, from sklearn.metrics.

Writes tests/engine/fixtures/model-metrics-reference.json, which tests/engine/test_modelMetrics.ts
compares the engine against at a relative error of 1e-12. Each case is a generated column of actual
values beside a column of predicted values (some rows blank, which the engine leaves out, so they are
removed before the call) and the formula's answer from scikit-learn. Where scikit-learn answers nan
(zero_division=nan, one class for roc_auc_score, force_finite=False for r2_score) the engine answers
#DIV/0!.

Regenerate with:  uv run tests/tools/generate_model_metrics_reference.py
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np
from sklearn import metrics

SEED = 1400
CASES_PER_KIND = 40
OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "model-metrics-reference.json"
DIV0 = "#DIV/0!"

rng = random.Random(SEED)
warnings.simplefilter("ignore")


def blanked(actual, predicted):
    """The rows, with a few cells blank, and the pairs left once a pair with a blank is removed."""
    share = rng.choice([0, 0, 0.1])
    rows = [[a if rng.random() >= share else "", p if rng.random() >= share else ""] for a, p in zip(actual, predicted)]
    kept = [(a, p) for a, p in rows if a != "" and p != ""]
    return rows, [a for a, _ in kept], [p for _, p in kept]


def labels(n):
    kind = rng.choice(["binary", "binary", "multiclass", "text"])
    pool = [0, 1] if kind == "binary" else [rng.randint(-3, 9) for _ in range(rng.randint(2, 5))] if kind == "multiclass" else ["cat", "dog", "bird", "fish"][: rng.randint(2, 4)]
    actual = [rng.choice(pool) for _ in range(n)]
    agree = rng.random()
    return actual, [a if rng.random() < agree else rng.choice(pool) for a in actual]


def binary_labels(n):
    actual = [rng.choice([0, 1]) if rng.random() > 0.1 else 0 for _ in range(n)]
    agree = rng.random()
    return actual, [a if rng.random() < agree else rng.choice([0, 1]) for a in actual]


def answer(actual, compute):
    """One value's expected answer: #CALC! with no pair, #DIV/0! where scikit-learn answers nan or an infinity."""
    if not actual:
        return "#CALC!"
    value = float(compute())
    return [[value]] if math.isfinite(value) else DIV0


def formula(name, n, metric=None):
    option = "" if metric is None else f', "{metric}"'
    return f"={name}(A1:A{n}, B1:B{n}{option})"


def confusion_case():
    rows, actual, predicted = blanked(*labels(rng.randint(1, 40)))
    expected = metrics.confusion_matrix(actual, predicted).tolist() if actual else "#CALC!"
    return {"formula": formula("CONFUSION.MATRIX", len(rows)), "rows": rows, "expected": expected}


SCORES = {
    "accuracy": metrics.accuracy_score,
    "precision": lambda a, p: metrics.precision_score(a, p, zero_division=np.nan),
    "recall": lambda a, p: metrics.recall_score(a, p, zero_division=np.nan),
    "f1": lambda a, p: metrics.f1_score(a, p, zero_division=np.nan),
}


def classification_case():
    metric = rng.choice([None, *SCORES])
    make = labels if metric in (None, "accuracy") else binary_labels
    rows, actual, predicted = blanked(*make(rng.randint(1, rng.choice([3, 40]))))
    expected = answer(actual, lambda: SCORES[metric or "accuracy"](actual, predicted))
    return {"formula": formula("CLASSIFICATION.SCORE", len(rows), metric), "rows": rows, "expected": expected}


def roc_case():
    n = rng.randint(1, rng.choice([3, 40]))
    actual = [rng.choice([0, 1]) for _ in range(n)]
    digits = rng.choice([1, 2, 6])
    scores = [round(rng.random() + 0.4 * a * rng.random(), digits) for a in actual]
    rows, kept_actual, kept_scores = blanked(actual, scores)
    expected = answer(kept_actual, lambda: metrics.roc_auc_score(kept_actual, kept_scores))
    return {"formula": formula("ROC.AUC", len(rows)), "rows": rows, "expected": expected}


REGRESSIONS = {
    "r2": lambda a, p: metrics.r2_score(a, p, force_finite=False),
    "mae": metrics.mean_absolute_error,
    "rmse": metrics.root_mean_squared_error,
    "mape": metrics.mean_absolute_percentage_error,
}


def regression_case():
    metric = rng.choice([None, *REGRESSIONS])
    n = rng.randint(1, 40)
    scale = 10 ** rng.uniform(-3, 4)
    actual = [round(rng.gauss(5, 3) * scale, 6) or scale for _ in range(n)]
    noise = rng.random()
    predicted = [round(a + rng.gauss(0, noise) * scale, 6) for a in actual]
    rows, kept_actual, kept_predicted = blanked(actual, predicted)
    expected = answer(kept_actual, lambda: REGRESSIONS[metric or "r2"](kept_actual, kept_predicted))
    return {"formula": formula("REGRESSION.SCORE", len(rows), metric), "rows": rows, "expected": expected}


def main():
    makers = [confusion_case, classification_case, roc_case, regression_case]
    cases = [make() for make in makers for _ in range(CASES_PER_KIND)]
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    OUT.write_text(f'{{"scikit-learn": "1.9.0", "seed": {SEED}, "cases": [\n{lines}\n]}}\n')


main()
