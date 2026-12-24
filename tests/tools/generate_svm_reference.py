# /// script
# requires-python = ">=3.12"
# dependencies = ["scikit-learn==1.10.0", "numpy==2.5.2", "scipy==1.18.1", "threadpoolctl"]
# ///
"""SVM and SVM.PREDICT against scikit-learn 1.10.0: writes tests/engine/fixtures/svm-reference.json.

Run: uv run tests/tools/generate_svm_reference.py, then npx prettier --write tests/engine/fixtures/svm-reference.json

Each case is a training table (x rows and a class code or value each), a kernel, C, gamma and a task, fitted by SVC / SVR
with their other settings at their defaults, on one thread. It records gamma as libsvm used it, support_, dual_coef_,
intercept_, n_support_, n_iter_, and predict and decision_function at new points. A classifier is fitted on its labels'
np.unique codes, as the engine codes them. Every dot product the fit and the predictions take is checked to equal a sum
taken left to right, the engine's order, so BLAS's order cannot be what a test measures. An ordinary case is kept only
where the fit is stable: the same fit from x moved by MOVE (relative) keeps its support vectors and iterations with
coefficients within AGREE, and no new point's pair decision sits within MARGIN of 0 or ties its votes. Named edge cases
are kept whatever their margins: a fit that shrinks and unshrinks many times, a vote tie that one-vs-one and one-vs-rest
break differently, every support vector at its bound (rho from the middle of the bounds), a constant target with no
support vector, x with no spread ("scale" falls back to 1), gamma 0 and "auto".
"""

import json
from pathlib import Path

import numpy as np
import scipy.linalg.blas as blas
from sklearn.svm import SVC, SVR
from threadpoolctl import threadpool_limits

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "svm-reference.json"
MOVE = 1e-12
AGREE = 1e-8
MARGIN = 1e-6
KERNELS = ["rbf", "linear", "poly"]
SHAPES = {"two classes": 2, "three classes": 3, "regression": 0}


def check_dots(x, new_x):
    rows = np.vstack([x, new_x])
    for a in rows:
        for b in rows:
            plain = 0.0
            for u, v in zip(a, b):
                plain += u * v
            assert plain == blas.ddot(a, b), "a dot product BLAS sums in another order"
            differences = a - b
            plain = 0.0
            for u in differences:
                plain += u * u
            assert plain == blas.ddot(differences, differences), "an rbf distance BLAS sums in another order"


def model_of(task, kernel, c, gamma):
    return SVR(kernel=kernel, C=c, gamma=gamma) if task == "regression" else SVC(kernel=kernel, C=c, gamma=gamma)


def has_margin(model, new_x, classes):
    if classes == 0:
        return True
    raw = model._decision_function(new_x).reshape(len(new_x), -1)
    if np.min(np.abs(raw)) <= MARGIN:
        return False
    pairs = [(i, j) for i in range(classes) for j in range(i + 1, classes)]
    for row in raw:
        votes = np.zeros(classes)
        for p, (i, j) in enumerate(pairs):
            votes[i if row[p] > 0 else j] += 1
        if np.sum(votes == votes.max()) > 1:
            return False
    return True


def is_stable(model, x, y, task, kernel, c, gamma):
    moved = x * (1 + MOVE * np.sin(np.arange(x.size)).reshape(x.shape))
    again = model_of(task, kernel, c, gamma).fit(moved, y)
    if not np.array_equal(model.support_, again.support_) or not np.array_equal(np.atleast_1d(model.n_iter_), np.atleast_1d(again.n_iter_)):
        return False
    scale = max(1.0, np.max(np.abs(model.dual_coef_)))
    return np.max(np.abs(model.dual_coef_ - again.dual_coef_)) <= AGREE * scale


def fitted(name, x, y, new_x, task, kernel, c, gamma, edge=False):
    check_dots(x, new_x)
    model = model_of(task, kernel, c, gamma).fit(x, y)
    classes = 0 if task == "regression" else len(np.unique(y))
    if not edge and not (has_margin(model, new_x, classes) and is_stable(model, x, y, task, kernel, c, gamma)):
        return None
    case = {
        "name": name,
        "task": task,
        "kernel": kernel,
        "C": c,
        "gamma": gamma,
        "x": x.tolist(),
        "y": y.tolist(),
        "new_x": new_x.tolist(),
        "gamma_value": float(model._gamma),
        "support": model.support_.tolist(),
        "dual_coef": model.dual_coef_.tolist(),
        "intercept": np.atleast_1d(model.intercept_).tolist(),
        "n_support": np.atleast_1d(model.n_support_).tolist(),
        "n_iter": np.atleast_1d(model.n_iter_).tolist(),
        "predict": model.predict(new_x).tolist(),
    }
    if classes:
        case["decision"] = np.asarray(model.decision_function(new_x)).tolist()
    return case


def table(seed, classes, columns):
    rs = np.random.RandomState(seed)
    x = rs.normal(size=(24, columns))
    new_x = rs.normal(size=(6, columns))
    if classes == 0:
        return x, np.sin(x[:, 0]) + 0.3 * x[:, -1] + 0.1 * rs.normal(size=24), new_x
    centres = rs.normal(scale=1.5, size=(classes, columns))
    labels = np.arange(24) % classes
    return x + centres[labels], labels.astype(float), new_x


def ordinary_cases():
    cases = []
    settings = [(1.0, "scale"), (10.0, "auto"), (0.5, 0.7)]
    for kernel in KERNELS:
        for shape, classes in SHAPES.items():
            for c, gamma in settings:
                task = "regression" if classes == 0 else "classification"
                for seed in range(100):
                    x, y, new_x = table(seed, classes, 2 if seed % 2 == 0 else 3)
                    case = fitted(f"{kernel}, {shape}, C {c}, gamma {gamma}", x, y, new_x, task, kernel, c, gamma)
                    if case:
                        cases.append(case)
                        break
                else:
                    raise RuntimeError(f"no stable seed for {kernel}, {shape}, C {c}, gamma {gamma}")
    return cases


def edge_cases():
    cases = []
    rs = np.random.RandomState(3)
    x, y = rs.randn(30, 3), rs.randint(2, size=30).astype(float)
    cases.append(fitted("shrinking and unshrinking over many iterations", x, y, rs.randn(4, 3), "classification", "linear", 10.0, "scale", edge=True))
    rs = np.random.RandomState(0)
    x, y = rs.randint(-5, 6, (9, 2)).astype(float), np.repeat(np.arange(3), 3).astype(float)
    cases.append(fitted("a vote tie one-vs-one and one-vs-rest break differently", x, y, np.array([[-2.0, 6.0]]), "classification", "linear", 1.0, "scale", edge=True))
    rs = np.random.RandomState(5)
    x, y = rs.randn(16, 2), np.arange(16) % 2.0
    cases.append(fitted("every support vector at its bound", x, y, rs.randn(3, 2), "classification", "rbf", 0.01, "scale", edge=True))
    cases.append(fitted("a constant target with no support vector", rs.randn(5, 2), np.ones(5), rs.randn(2, 2), "regression", "rbf", 1.0, "scale", edge=True))
    flat = np.ones((4, 1))
    cases.append(fitted("x with no spread", flat, np.array([0.0, 1.0, 0.0, 1.0]), np.array([[1.0], [2.0]]), "classification", "rbf", 1.0, "scale", edge=True))
    cases.append(fitted("gamma 0", rs.randn(8, 2), np.arange(8) % 2.0, rs.randn(2, 2), "classification", "rbf", 1.0, 0.0, edge=True))
    cases.append(fitted("poly with gamma auto, regression", rs.randn(10, 2), rs.randn(10), rs.randn(3, 2), "regression", "poly", 2.0, "auto", edge=True))
    huge = np.array([[1.4e19], [1.4e19]])
    cases.append(fitted("a kernel entry that overflows float32 when doubled", huge, np.array([0.0, 1.0]), np.array([[1.0]]), "classification", "linear", 1e-29, "scale", edge=True))
    overflowing = np.array([[1e20], [0.0], [1e20], [0.0]])
    for task in ["classification", "regression"]:
        name = f"a kernel matrix overflowing float32, so a gradient is NaN and a later bound replaces it, {task}"
        cases.append(fitted(name, overflowing, np.array([0.0, 0.0, 1.0, 1.0]), np.array([[0.0]]), task, "linear", 1.0, "scale", edge=True))
    return cases


def main():
    with threadpool_limits(limits=1):
        cases = ordinary_cases()
        edges = edge_cases()
    assert all(abs(c) == edge["C"] for edge in edges[2:3] for c in np.ravel(edge["dual_coef"])), "the bound edge has a free support vector"
    assert edges[3]["support"] == [], "the constant target has a support vector"
    OUT.write_text(json.dumps({"cases": cases, "edges": edges}) + "\n")
    print(f"wrote {len(cases)} cases and {len(edges)} edges to {OUT}")


if __name__ == "__main__":
    main()
