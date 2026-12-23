# /// script
# requires-python = ">=3.12"
# dependencies = ["scikit-learn==1.10.0", "numpy==2.5.2", "scipy==1.18.1"]
# ///
"""TREE and TREE.PREDICT against scikit-learn 1.10.0: writes tests/engine/fixtures/tree-reference.json.

Run: uv run tests/tools/generate_tree_reference.py

Each case is a training set (x rows, a label or value each), the tree's settings (criterion, max_depth, min_samples_leaf,
random_state) and new points. It records the fitted tree_ arrays (children, feature, threshold, node samples, impurity,
value, node depth), feature_importances_, and predict, predict_proba (classifiers) and apply at the new points. A leaf's
feature is written as -1 and its threshold as null. Named cases pin the edges: equally good features whose winner follows
the seed, constant features at the root and below it, XOR, values that collapse in float32, near-constant columns,
fractional and whole min_samples_leaf, max_depth, one row, one class, and regression with repeated x and large offsets.
A classifier is fitted on its labels' np.unique codes, as the engine codes them, so fractional labels are classes too.
"""

import json
import math
import random
import warnings
from pathlib import Path

import numpy as np
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "tree-reference.json"
SEED = 400
CLASSIFIERS = {"gini", "entropy", "log_loss"}
rng = random.Random(SEED)
cases = []


def node_depths(tree):
    depths = [0] * tree.node_count
    for node in range(tree.node_count):
        for child in (tree.children_left[node], tree.children_right[node]):
            if child >= 0:
                depths[child] = depths[node] + 1
    return depths


def tree_arrays(tree):
    leaf = tree.children_left == -1
    return {
        "left": tree.children_left.tolist(),
        "right": tree.children_right.tolist(),
        "feature": [-1 if is_leaf else int(f) for f, is_leaf in zip(tree.feature, leaf)],
        "threshold": [None if is_leaf else float(t) for t, is_leaf in zip(tree.threshold, leaf)],
        "samples": tree.n_node_samples.tolist(),
        "impurity": tree.impurity.tolist(),
        "value": [row[0].tolist() for row in tree.value],
        "depth": node_depths(tree),
    }


def add(name, x, y, criterion="gini", max_depth=None, min_leaf=1, seed=0, new_x=None):
    new_x = x if new_x is None else new_x
    model_class = DecisionTreeClassifier if criterion in CLASSIFIERS else DecisionTreeRegressor
    classes, codes = np.unique(np.array(y), return_inverse=True)
    target = codes if criterion in CLASSIFIERS else np.array(y, dtype=float)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", FutureWarning)
        model = model_class(criterion=criterion, max_depth=max_depth, min_samples_leaf=min_leaf, random_state=seed)
        model.fit(np.array(x, dtype=float), target)
    points = np.array(new_x, dtype=float)
    predicted = model.predict(points)
    case = {
        "name": name,
        "x": x,
        "y": y,
        "criterion": criterion,
        "maxDepth": max_depth,
        "minLeaf": min_leaf,
        "seed": seed,
        "newX": new_x,
        "tree": tree_arrays(model.tree_),
        "importances": model.feature_importances_.tolist(),
        "predict": (classes[predicted.astype(int)] if criterion in CLASSIFIERS else predicted).tolist(),
        "proba": model.predict_proba(points).tolist() if criterion in CLASSIFIERS else None,
        "apply": model.apply(points).tolist(),
    }
    cases.append(case)
    return model


def blobs(rows, features, classes, decimals=2):
    centres = [[rng.uniform(-3, 3) for _ in range(features)] for _ in range(classes)]
    y = [rng.randrange(classes) for _ in range(rows)]
    x = [[round(rng.gauss(centres[label][f], 1.2), decimals) for f in range(features)] for label in y]
    return x, y


def regression(rows, features, offset=0.0, levels=None):
    x = [[rng.randrange(levels) if levels else round(rng.uniform(-5, 5), 3) for _ in range(features)] for _ in range(rows)]
    y = [round(offset + sum((f + 1) * row[f] for f in range(features)) + rng.gauss(0, 1), 4) for row in x]
    return x, y


def generated():
    for index in range(8):
        x, y = blobs(rng.randrange(20, 90), rng.randrange(1, 5), rng.randrange(2, 5))
        new_x, _ = blobs(10, len(x[0]), 2)
        criterion = ["gini", "entropy", "log_loss"][index % 3]
        add(f"blobs {index}", x, y, criterion, seed=rng.choice([0, 1, 7, 4294967295]), new_x=new_x)
    for index in range(6):
        x, y = regression(rng.randrange(15, 80), rng.randrange(1, 4), levels=rng.choice([None, 5]))
        add(f"regression {index}", x, y, ["squared_error", "friedman_mse"][index % 2], seed=rng.choice([0, 3, 42]))


def seed_ties():
    x0, y = blobs(40, 1, 2)
    x = [[row[0], row[0], row[0] * 2] for row in x0]
    chosen = {add(f"duplicate columns seed {seed}", x, y, seed=seed).tree_.feature[0] for seed in range(6)}
    assert len(chosen) > 1, "the seeds should choose different root features"
    xor_x = [[a, b, a] for a in (0, 1) for b in (0, 1)] * 3
    xor_y = [row[0] ^ row[1] for row in xor_x]
    for seed in (0, 5):
        add(f"xor seed {seed}", xor_x, xor_y, seed=seed)


def constants():
    x, y = blobs(30, 2, 3)
    add("constant columns at the root", [[5, row[0], 5, row[1]] for row in x], y, seed=2)
    below = [[row[0], 1 if row[0] > 0 else rng.choice([2, 3]), row[1]] for row in x]
    add("a column constant below the root", below, y, "entropy", seed=9)
    add("all columns constant", [[1, 2]] * 6, [0, 1, 0, 1, 1, 0])


def float32_edges():
    base = [1 + k * 1e-9 for k in range(10)] + [2 + k * 1e-8 for k in range(10)]
    y = [k % 2 for k in range(10)] + [1] * 10
    add("float32 collapse", [[v] for v in base], y, new_x=[[1.0], [1.5], [2.0], [1.4999999], [1.5000001]])
    near = [[3 + k * 5e-8, k] for k in range(12)]
    add("near-constant column", near, [k // 6 for k in range(12)], seed=4)
    chain = [[k * 6e-8] for k in range(20)]
    add("threshold chain", chain, [k // 10 for k in range(20)], "squared_error")
    big = [[1e30 * (k + 1)] for k in range(8)]
    add("large values", big, [k % 3 for k in range(8)], new_x=[[1e30], [2.5e30], [9e30]])


def settings():
    x, y = blobs(60, 3, 3)
    add("min_leaf 5", x, y, min_leaf=5, seed=1)
    add("min_leaf fraction", x, y, min_leaf=0.15, seed=1)
    add("max_depth 2", x, y, max_depth=2, seed=1)
    add("max_depth 1 min_leaf 7", x, y, "entropy", max_depth=1, min_leaf=7)
    rx, ry = regression(50, 2, levels=4)
    add("regression min_leaf 4 depth 3", rx, ry, "squared_error", max_depth=3, min_leaf=4)


def small():
    add("one row", [[1.5, 2]], [3], new_x=[[0, 0], [9, 9]])
    add("one class", [[1], [2], [3]], [7, 7, 7])
    add("one row regression", [[1.5]], [2.25], "squared_error")
    add("unsplittable", [[1], [1], [1], [1]], [0, 1, 1, 0], "squared_error")
    add("text labels", [[k] for k in range(9)], ["b", "a", "c"] * 3, "entropy")
    add("fractional labels", [[k, k % 3] for k in range(12)], [0.5, 1.5, 2.5, 0.5] * 3)


def regression_order():
    for rows in (15, 16, 17, 33):
        x, y = regression(rows, 2, offset=1e6, levels=3)
        add(f"offset {rows} rows", x, y, "squared_error", seed=rows)
    x, y = regression(240, 4, levels=6)
    add("repeated values 240 rows", x, y, "squared_error", seed=11)
    cx, cy = blobs(400, 4, 4, decimals=1)
    add("blobs 400 rows", cx, cy, seed=13)


generated()
seed_ties()
constants()
float32_edges()
settings()
small()
regression_order()
assert all(math.isfinite(v) for case in cases for v in case["tree"]["impurity"])
OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
