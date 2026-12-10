# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.2", "scikit-learn==1.9.0"]
# ///
"""Reference answers for the model metrics, from sklearn.metrics.

Writes tests/engine/fixtures/model-metrics-reference.json (CONFUSION.MATRIX, CLASSIFICATION.SCORE,
ROC.AUC and REGRESSION.SCORE), which tests/engine/test_modelMetrics.ts compares the engine against at
a relative error of 1e-12, then tests/engine/fixtures/model-metrics-2-reference.json
(CLASSIFICATION.SCORE's averages, "balanced_accuracy" and "mcc", COHEN.KAPPA, LOG.LOSS, BRIER.SCORE,
AVERAGE.PRECISION and CLASSIFICATION.CURVE), which tests/engine/test_modelMetrics2.ts checks alike. Each case is a generated column of actual
values beside a column of predicted values (some rows blank, which the engine leaves out, so they are
removed before the call) and the formula's answer from scikit-learn. Where scikit-learn answers nan
(zero_division=nan, one class for roc_auc_score, force_finite=False for r2_score) the engine answers
#DIV/0!; so does log_loss's refusal of one class, and a probability outside 0..1, which scikit-learn
refuses, is #NUM!. A curve's threshold of inf, and the precision-recall curve's last point, which has
none, are written blank.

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
NUM = "#NUM!"
OUT_ROUND_2 = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "model-metrics-2-reference.json"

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


def formula(name, n, *words):
    options = "".join(f', "{word}"' for word in words if word is not None)
    return f"={name}(A1:A{n}, B1:B{n}{options})"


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


def any_labels(n):
    """Labels of any kind, the predicted ones sometimes missing a class (zero_division's case)."""
    kind = rng.choice(["binary", "multiclass", "multiclass", "text"])
    pool = [0, 1] if kind == "binary" else [rng.randint(-3, 9) for _ in range(rng.randint(2, 5))] if kind == "multiclass" else ["cat", "dog", "bird", "fish"][: rng.randint(2, 4)]
    predicted_pool = pool if rng.random() < 0.7 else pool[: max(1, len(pool) - 1)]
    actual = [rng.choice(pool) for _ in range(n)]
    agree = rng.random()
    return actual, [a if rng.random() < agree and a in predicted_pool else rng.choice(predicted_pool) for a in actual]


AVERAGED = {"precision": metrics.precision_score, "recall": metrics.recall_score, "f1": metrics.f1_score}


def averaged_case():
    metric, average = rng.choice(list(AVERAGED)), rng.choice(["macro", "weighted", "micro"])
    rows, actual, predicted = blanked(*any_labels(rng.randint(1, rng.choice([4, 40]))))
    expected = answer(actual, lambda: AVERAGED[metric](actual, predicted, average=average))
    return {"formula": formula("CLASSIFICATION.SCORE", len(rows), metric, average), "rows": rows, "expected": expected}


MATRIX = {"balanced_accuracy": metrics.balanced_accuracy_score, "mcc": metrics.matthews_corrcoef}


def matrix_case():
    metric = rng.choice(list(MATRIX))
    rows, actual, predicted = blanked(*any_labels(rng.randint(1, rng.choice([4, 40]))))
    expected = answer(actual, lambda: MATRIX[metric](actual, predicted))
    return {"formula": formula("CLASSIFICATION.SCORE", len(rows), metric), "rows": rows, "expected": expected}


def kappa_case():
    weights = rng.choice([None, "none", "linear", "quadratic"])
    rows, actual, predicted = blanked(*any_labels(rng.randint(1, rng.choice([4, 40]))))
    scored = None if weights == "none" else weights
    expected = answer(actual, lambda: metrics.cohen_kappa_score(actual, predicted, weights=scored))
    return {"formula": formula("COHEN.KAPPA", len(rows), weights), "rows": rows, "expected": expected}


def probability(label):
    """A probability of 1, at times exactly 0 or 1 (log_loss clips them), rarely outside 0..1."""
    roll = rng.random()
    if roll < 0.08:
        return rng.choice([0, 1])
    if roll < 0.1:
        return rng.choice([-0.25, 1.5])
    return round(min(1.0, rng.random() * 0.7 + 0.3 * label * rng.random()), rng.choice([1, 2, 6]))


def binary_actual(n):
    return [rng.choice([0, 1]) if rng.random() > 0.1 else 1 for _ in range(n)]


def refused(compute):
    """scikit-learn's ValueError: a probability outside 0..1 (#NUM!) or one class for log_loss (#DIV/0!)."""
    try:
        return compute()
    except ValueError as error:
        return NUM if "y_prob contains values" in str(error) else DIV0


def probability_case():
    name, score = rng.choice([("LOG.LOSS", metrics.log_loss), ("BRIER.SCORE", metrics.brier_score_loss)])
    actual = binary_actual(rng.randint(1, rng.choice([3, 40])))
    rows, kept, probabilities = blanked(actual, [probability(a) for a in actual])
    value = refused(lambda: answer(kept, lambda: score(kept, probabilities)))
    return {"formula": formula(name, len(rows)), "rows": rows, "expected": value}


def scores_for(actual):
    digits = rng.choice([1, 2, 6])
    return [round(rng.random() + 0.4 * a * rng.random(), digits) for a in actual]


def average_precision_case():
    actual = [rng.choice([0, 1]) for _ in range(rng.randint(1, rng.choice([3, 40])))]
    rows, kept, scores = blanked(actual, scores_for(actual))
    expected = "#CALC!" if not kept else DIV0 if 1 not in kept else [[float(metrics.average_precision_score(kept, scores))]]
    return {"formula": formula("AVERAGE.PRECISION", len(rows)), "rows": rows, "expected": expected}


def written(values):
    return [["" if math.isinf(value) else float(value) for value in row] for row in values]


def curve_points(curve, actual, scores):
    if curve == "pr":
        precision, recall, thresholds = metrics.precision_recall_curve(actual, scores)
        return [["precision", "recall", "threshold"], *written(zip(precision, recall, [*thresholds, math.inf]))]
    fpr, tpr, thresholds = metrics.roc_curve(actual, scores)
    return [["fpr", "tpr", "threshold"], *written(zip(fpr, tpr, thresholds))]


def curve_case():
    curve = rng.choice([None, "roc", "pr"])
    actual = [rng.choice([0, 1]) for _ in range(rng.randint(1, rng.choice([4, 40])))]
    rows, kept, scores = blanked(actual, scores_for(actual))
    one_class = 1 not in kept or (curve != "pr" and 0 not in kept)
    expected = "#CALC!" if not kept else DIV0 if one_class else curve_points(curve or "roc", kept, scores)
    return {"formula": formula("CLASSIFICATION.CURVE", len(rows), curve), "rows": rows, "expected": expected}


def write(out, makers):
    cases = [make() for make in makers for _ in range(CASES_PER_KIND)]
    lines = ",\n".join(f"  {json.dumps(each)}" for each in cases)
    out.write_text(f'{{"scikit-learn": "1.9.0", "seed": {SEED}, "cases": [\n{lines}\n]}}\n')


def main():
    write(OUT, [confusion_case, classification_case, roc_case, regression_case])
    write(OUT_ROUND_2, [averaged_case, matrix_case, kappa_case, probability_case, average_precision_case, curve_case])


main()
