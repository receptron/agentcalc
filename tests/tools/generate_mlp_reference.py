# /// script
# requires-python = ">=3.12"
# dependencies = ["scikit-learn==1.10.0", "numpy==2.5.2", "scipy==1.18.1", "threadpoolctl"]
# ///
"""MLP and MLP.PREDICT against scikit-learn 1.10.0: writes tests/engine/fixtures/mlp-reference.json.

Run: uv run tests/tools/generate_mlp_reference.py, then npx prettier --write tests/engine/fixtures/mlp-reference.json

Each case is a training table (x rows and a class code or value each), hidden_layer_sizes, an activation, a task and
packed starting weights (_pack's order), fitted by MLPClassifier / MLPRegressor(solver="lbfgs") with its other settings
at their defaults, on one thread, the starting weights put in place of _initialize's random ones. It records the packed
trained weights, loss_, n_iter_, scipy's success, and predict and predict_proba at new points. A classifier is fitted on
its labels' np.unique codes, as the engine codes them. An ordinary case is kept only where the fit is stable: the same
fit from weights moved by MOVE (relative) stops at the same step with weights within AGREE, no prediction sits within
MARGIN of a tie and no ReLU unit's input sits within MARGIN of 0 at the end. Named edge cases are kept whatever their
margins: fits stopped by max_iter 1, 2, 5 and 12 (a parameter the formula does not offer, which the tests pass to the
engine's fit) and a start where the gradient is already within tol. Every case also records the loss and gradient at its
starting weights, which pin backpropagation apart from L-BFGS-B. Under "optimizer" it writes scipy's minimize(method="L-BFGS-B")
on functions the tests rebuild: Rosenbrock's from random starts, stopped by maxiter or not, past the ten-pair memory, and
capped at the very iteration it converges on (which scipy reports as not converged); and bowls whose gradient lies after a
few evaluations, so that line searches fail with pairs in memory, the memory is cleared, a step's curvature is too small to
keep, and the last search fails on an empty memory.
"""

import json
from pathlib import Path

import numpy as np
import scipy.optimize
from sklearn.neural_network import MLPClassifier, MLPRegressor
from threadpoolctl import threadpool_limits

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "mlp-reference.json"
MOVE = 1e-12
AGREE = 1e-8
MARGIN = 1e-6
ACTIVATIONS = ["relu", "tanh", "logistic", "identity"]
LIE = 50
QUARTIC = 0.1
# (variables, truthful calls, lie): searches that fail with pairs in memory, one whose retry on a cleared memory goes on, and a skipped curvature.
LYING_QUARTICS = [(2, 5, 5.0), (3, 5, 5.0), (5, 3, 50.0), (5, 5, 5.0)]
RESULTS = []
MINIMIZE = scipy.optimize.minimize


def recording_minimize(fun, x0, **kwargs):
    loss, gradient = fun(x0, *kwargs["args"])
    result = MINIMIZE(fun, x0, **kwargs)
    RESULTS.append((result, float(loss), np.array(gradient).tolist()))
    return result


scipy.optimize.minimize = recording_minimize


def layer_units(x, hidden, outputs):
    return [x.shape[1], *hidden, outputs]


def unpacked(weights, units):
    coefs, intercepts, at = [], [], 0
    for fan_in, fan_out in zip(units[:-1], units[1:]):
        coefs.append(np.array(weights[at : at + fan_in * fan_out]).reshape(fan_in, fan_out))
        at += fan_in * fan_out
    for fan_out in units[1:]:
        intercepts.append(np.array(weights[at : at + fan_out]))
        at += fan_out
    return coefs, intercepts


def started(base, weights):
    class Started(base):
        def _initialize(self, y, units, dtype):
            super()._initialize(y, units, dtype)
            self.coefs_, self.intercepts_ = unpacked(weights, units)

    return Started


def outputs_of(task, y):
    return 1 if task == "regression" or len(np.unique(y)) == 2 else len(np.unique(y))


def model_of(case, weights, max_iter=200):
    base = MLPRegressor if case["task"] == "regression" else MLPClassifier
    return started(base, weights)(hidden_layer_sizes=case["hidden"], activation=case["activation"], solver="lbfgs", max_iter=max_iter)


def fitted(case, weights, max_iter=200):
    x, y = np.array(case["x"]), np.array(case["y"])
    RESULTS.clear()
    model = model_of(case, weights, max_iter).fit(x, y)
    return model, RESULTS[-1][0]


def packed(model):
    return np.hstack([layer.ravel() for layer in model.coefs_ + model.intercepts_])


def stable(case, model, result):
    moved = np.array(case["weights"]) * (1 + MOVE)
    other, other_result = fitted(case, moved)
    if other.n_iter_ != model.n_iter_ or other_result.success != result.success:
        return False
    return np.max(np.abs(packed(other) - packed(model)) / np.maximum(1, np.abs(packed(model)))) < AGREE


def no_ties(case, model):
    points = np.array(case["x"] + case["new_x"])
    if case["task"] == "classification":
        proba = np.sort(model.predict_proba(points), axis=1)
        if np.any(proba[:, -1] - proba[:, -2] < MARGIN):
            return False
    if case["activation"] != "relu":
        return True
    inputs = points
    for coef, intercept in zip(model.coefs_[:-1], model.intercepts_[:-1]):
        z = inputs @ coef + intercept
        if np.any(np.abs(z) < MARGIN):
            return False
        inputs = np.maximum(z, 0)
    return True


def recorded(case, max_iter=200, edge=False):
    model, result = fitted(case, case["weights"], max_iter)
    if not edge and not (stable(case, model, result) and no_ties(case, model)):
        return None
    new_x = np.array(case["new_x"])
    record = {**case, "max_iter": max_iter, "trained": packed(model).tolist(), "loss": float(model.loss_)}
    record |= {"n_iter": int(model.n_iter_), "converged": bool(result.success), "predict": model.predict(new_x).tolist()}
    model, result = fitted(case, case["weights"], max_iter)
    record |= {"start_loss": RESULTS[-1][1], "start_gradient": RESULTS[-1][2]}
    if case["task"] == "classification":
        record["proba"] = model.predict_proba(new_x).tolist()
    return record


def start_weights(seed, units, scale=0.5):
    count = sum((fan_in + 1) * fan_out for fan_in, fan_out in zip(units[:-1], units[1:]))
    return np.round(np.random.RandomState(seed).uniform(-scale, scale, count), 3).tolist()


def table(seed, rows, width, classes):
    rng = np.random.RandomState(seed)
    x = np.round(rng.normal(size=(rows, width)), 2)
    if classes == 0:
        y = np.round(np.sin(x[:, 0]) + 0.5 * x[:, -1] + 0.1 * rng.normal(size=rows), 3)
    else:
        y = (np.floor((x[:, 0] - 0.3 * x[:, -1]) * classes / 3 + classes / 2).clip(0, classes - 1)).astype(int)
    new_x = np.round(rng.normal(size=(5, width)), 2)
    return x.tolist(), y.tolist(), new_x.tolist()


def case_of(name, seed, rows, width, classes, hidden, activation, weight_seed):
    x, y, new_x = table(seed, rows, width, classes)
    task = "regression" if classes == 0 else "classification"
    units = layer_units(np.array(x), hidden, outputs_of(task, y))
    weights = start_weights(weight_seed, units)
    return {"name": name, "x": x, "y": y, "new_x": new_x, "hidden": hidden, "activation": activation, "task": task, "weights": weights}


def ordinary_cases():
    shapes = [
        ("binary", 1, 30, 2, 2, [3]),
        ("three classes", 2, 36, 2, 3, [4]),
        ("two hidden layers", 3, 30, 3, 3, [3, 2]),
        ("regression", 4, 25, 2, 0, [4]),
        ("regression, two layers", 5, 20, 1, 0, [3, 2]),
    ]
    cases = []
    for name, seed, rows, width, classes, hidden in shapes:
        for activation in ACTIVATIONS:
            for weight_seed in [0, 1, 2]:
                record = recorded(case_of(f"{name}, {activation}, weights {weight_seed}", seed, rows, width, classes, hidden, activation, weight_seed))
                if record:
                    cases.append(record)
                    break
    return cases


def edge_cases():
    cases = []
    for cap in [1, 2, 5, 12]:
        for name, seed, rows, width, classes, hidden, activation in [
            ("three classes", 2, 36, 2, 3, [4], "tanh"),
            ("regression", 4, 25, 2, 0, [4], "relu"),
        ]:
            case = case_of(f"{name} stopped by max_iter {cap}", seed, rows, width, classes, hidden, activation, 0)
            cases.append(recorded(case, max_iter=cap, edge=True))
    at_rest = case_of("a start already within tol", 4, 25, 2, 0, [2], "identity", 0)
    at_rest["weights"] = [0.0] * len(at_rest["weights"])
    at_rest["y"] = [0.0] * len(at_rest["y"])
    cases.append(recorded(at_rest, edge=True))
    return cases + numeric_edges()


def saturated(name, seed, rows, classes, intercepts):
    """A start whose output intercepts push every row to one class: the wrong rows' probabilities clip at eps."""
    case = case_of(name, seed, rows, 2, classes, [3], "tanh", 0)
    case["weights"][-len(intercepts) :] = intercepts
    return recorded(case, max_iter=1, edge=True)


def numeric_edges():
    """A trial step whose loss overflows (L-BFGS-B's C keeps the value), starts saturated wrong, a ReLU exactly at 0, and
    a stop on the loss's relative decrease (with its control at a fifth of the scale, which takes another iteration)."""
    overflow = {"name": "a trial step whose loss overflows", "x": [[1e155]], "y": [0.001], "new_x": [[1.0]], "hidden": [1]}
    overflow |= {"activation": "identity", "task": "regression", "weights": [0.0, 1.0, 0.0, 0.0]}
    kink = {"name": "a ReLU exactly at 0", "x": [[1.0], [2.0], [0.5]], "y": [0, 1, 0], "new_x": [[1.5]], "hidden": [1]}
    kink |= {"activation": "relu", "task": "classification", "weights": [1.0, 0.7, -1.0, 0.2]}
    decrease = {"name": "a stop on the relative decrease", "x": [[0.0], [0.0]], "y": [50001.25, -49998.75], "new_x": [[1.0]], "hidden": [1]}
    decrease |= {"activation": "relu", "task": "regression", "weights": [0.0, 0.0, 0.0, 0.0]}
    control = decrease | {"name": "the relative decrease at a fifth of the scale", "y": [10001.25, -9998.75]}
    return [
        recorded(overflow, edge=True),
        recorded(decrease, edge=True),
        recorded(control, edge=True),
        saturated("two classes started saturated", 1, 30, 2, [60.0]),
        saturated("three classes started saturated", 2, 36, 3, [800.0, 0.0, 0.0]),
        recorded(kink, max_iter=1, edge=True),
    ]


def rosenbrock(x):
    a = x[1:] - x[:-1] ** 2
    gradient = np.zeros_like(x)
    gradient[:-1] += -400 * x[:-1] * a - 2 * (1 - x[:-1])
    gradient[1:] += 200 * a
    return float(np.sum(100 * a**2 + (1 - x[:-1]) ** 2)), gradient


def lying(after, lie, quartic):
    """x·x, or a quartic bowl, whose gradient is told truly for `after` calls and pushed outward by `lie` after."""
    calls = []

    def lying_slope(x):
        calls.append(None)
        total = np.sum(x)
        weights = np.arange(1, len(x) + 1)
        value = np.sum(weights * (x - 1) ** 2) + QUARTIC * total**4 if quartic else np.sum(x**2)
        gradient = 2 * weights * (x - 1) + 4 * QUARTIC * total**3 if quartic else 2 * x
        return float(value), gradient + (0 if len(calls) <= after else lie) * np.sign(x)

    return lying_slope


def optimized(name, f, x0, maxiter, lie=None):
    result = MINIMIZE(f, np.array(x0), jac=True, method="L-BFGS-B", options={"maxiter": maxiter, "gtol": 1e-4})
    record = {"name": name, "x0": x0, "maxiter": maxiter, "x": result.x.tolist(), "fun": float(result.fun), "nit": int(result.nit), "success": bool(result.success)}
    return record | ({"after": lie[0], "lie": lie[1]} if lie else {})


def optimizer_cases():
    rng = np.random.RandomState(0)
    cases = []
    for n in [2, 5, 20]:
        x0 = rng.uniform(-2, 2, n).tolist()
        cases += [optimized("rosenbrock", rosenbrock, x0, maxiter) for maxiter in ([3, 15, 200] if n < 20 else [3, 15])]
        if n < 20:
            cases.append(optimized("rosenbrock", rosenbrock, x0, cases[-1]["nit"]))
    cases.append(optimized("lying slope", lying(1, LIE, False), [1.0, -2.0], 200, (1, LIE)))
    for n, after, lie in LYING_QUARTICS:
        x0 = [2.0 if i % 2 == 0 else -1.5 for i in range(n)]
        cases.append(optimized("lying quartic", lying(after, lie, True), x0, 200, (after, lie)))
    return cases


def main():
    with threadpool_limits(1):
        cases = ordinary_cases() + edge_cases()
    OUT.write_text(json.dumps({"cases": cases, "optimizer": optimizer_cases()}) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


main()
