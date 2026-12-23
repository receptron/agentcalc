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
fractional and whole min_samples_leaf, max_depth, one row, one class, and regression with repeated x and large offsets
(two of them so far from 0 that rounding makes every split's improvement negative, and the root stays a leaf).
It also writes tree-sort-reference.json: the order scikit-learn's introsort leaves arrays in, among them McIlroy adversaries
that drive it into its heapsort fallback.
A classifier is fitted on its labels' np.unique codes, as the engine codes them, so fractional labels are classes too.
"""

import json
import math
import random
import warnings
from decimal import Decimal, getcontext
from pathlib import Path

import numpy as np
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor
from sklearn.utils._sorting import _py_simultaneous_sort

OUT = Path(__file__).resolve().parents[1] / "engine" / "fixtures" / "tree-reference.json"
SORT_OUT = OUT.with_name("tree-sort-reference.json")
ENTROPY_OUT = OUT.with_name("tree-entropy-reference.json")
LN_DIGITS = 60
ENTROPY_MAX_ROWS = 60
IMPORTANCE_SEED = 12
CONSTANT_PAIR_SEEDS = 6
# The counts at which macOS libm's log was found an ulp off; kept whatever the generating host's libm does.
PINNED_ENTROPY_COUNTS = [[14, 23], [23, 14]]
GAS = float("inf")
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
    # float32(1 + 1e-7) is the next float32 above 1, so the two stay together where a double sum would part them.
    add("float32 sum at the split", [[1.0], [1.0000001192092896], [2.0]], [0, 1, 1])
    pair = [1.0, 1.0000001192092896]
    beside = [[pair[k % 2], (k // 2) % 2, (k // 2) % 2] for k in range(8)]
    add("float32 sum beside tied columns", beside, [k % 2 for k in range(8)], seed=3)
    # The pair is constant once summed in float32, which sets it aside and so changes the seeded draws at the children.
    rows = [[pair[k % 2], (k // 2) % 2, (k // 2) % 2, k // 8] for k in range(16)]
    for seed in range(CONSTANT_PAIR_SEEDS):
        add(f"float32 constant pair, seed {seed}", rows, [2 * (k // 8) + (k // 2) % 2 for k in range(16)], seed=seed)
    # In float32 the tolerance cancels -1e-7 exactly, so the two values stay together; with a double tolerance they part.
    add("float32 tolerance cancellation", [[-1e-7], [0]], [0, 1])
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
    # A position too near the start is passed over without moving the sums, which decides the direction of the next update.
    skipped = [10000000.1, 10000000.4, 10000000.8, 10000000.4, 10000000.1, 10000000.8, 10000000.5]
    add("min_leaf skips before updating", [[0], [1], [1], [1], [2], [3], [3]], skipped, "squared_error", max_depth=1, min_leaf=2)
    # Eight features, so the importances are normalised by numpy's pairwise sum rather than a running one.
    r = np.random.RandomState(IMPORTANCE_SEED)
    add("eight features", r.randint(10, size=(32, 8)).tolist(), r.randint(3, size=32).tolist())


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
    for y in ([1e8, 100000008.0, 1e8, 100000001.0], [70000001.0, 7e7, 70000001.0, 7e7, 70000004.0, 70000002.0, 70000000.25]):
        model = add(f"cancelling split of {len(y)} rows", [[k] for k in range(len(y))], y, "squared_error")
        assert model.tree_.node_count == 1, "rounding makes every split's improvement negative, so the root stays a leaf"
    tiny = add("impurity at machine epsilon", [[0], [1]], [0.0, 2.0**-25], "squared_error")
    assert tiny.tree_.node_count == 1 and 0 < tiny.tree_.impurity[0] <= np.finfo(float).eps, "a node this pure is a leaf"
    slight = add("improvement of minus machine epsilon", [[0], [1], [1], [1]], [1.6000000200000002, 1.6, 1.6, 1.6], "squared_error")
    t = slight.tree_
    assert t.node_count == 3, "an improvement of exactly minus machine epsilon still splits"
    assert t.impurity[0] - (3 / 4) * t.impurity[2] - (1 / 4) * t.impurity[1] == -np.finfo(float).eps, "the cutoff is met with equality"
    # The second split's decrease is -2 eps, weighted by its half of the rows to exactly -eps, so it is kept.
    weighted = add("weighted cutoff below the root", [[0], [1], [1], [1], [2], [2], [2], [2]], [1.60000001, 1.6, 1.6, 1.6, 0, 0, 0, 0], "squared_error")
    assert weighted.tree_.node_count == 5, "the node's share of the rows scales its decrease up to the cutoff"
    # Taking the right child's share first leaves exactly -eps; taking the left's first rounds below it and keeps a leaf.
    ordered = add("improvement's subtraction order", [[0], [1], [0], [0], [0]], [1.4, 1.40000002, 1.4000000149999998, 1.4, 1.4000000099999999], "squared_error", max_depth=1)
    assert ordered.tree_.node_count == 3, "scikit-learn's order of the two children keeps this split"
    x, y = regression(240, 4, levels=6)
    add("repeated values 240 rows", x, y, "squared_error", seed=11)
    cx, cy = blobs(400, 4, 4, decimals=1)
    add("blobs 400 rows", cx, cy, seed=13)


def adversary(n):
    """McIlroy's killer adversary run against the splitter's introsort: values frozen lazily so that every median-of-three
    pivot is nearly the smallest, which sends the sort past its depth limit into heapsort."""
    value = [GAS] * n
    frozen = [0]
    candidate = [None]

    def compare(a, b):
        if value[a] == GAS and value[b] == GAS:
            value[a if a == candidate[0] else b] = frozen[0]
            frozen[0] += 1
        if value[a] == GAS:
            candidate[0] = a
        elif value[b] == GAS:
            candidate[0] = b
        return (value[a] > value[b]) - (value[a] < value[b])

    order = list(range(n))

    def median3(start, size):
        a, b, c = order[start], order[start + size // 2], order[start + size - 1]
        if compare(a, b) < 0:
            return b if compare(b, c) < 0 else (c if compare(a, c) < 0 else a)
        if compare(b, c) < 0:
            return a if compare(a, c) < 0 else c
        return b

    def walk(start, size):
        while size > 15:
            pivot = median3(start, size)
            scan = low = 0
            high = size
            while scan < high:
                side = compare(order[start + scan], pivot)
                if side < 0:
                    order[start + scan], order[start + low] = order[start + low], order[start + scan]
                    scan += 1
                    low += 1
                elif side > 0:
                    high -= 1
                    order[start + scan], order[start + high] = order[start + high], order[start + scan]
                else:
                    scan += 1
            walk(start, low)
            start += high
            size -= high

    walk(0, n)
    return [float(frozen[0] if v == GAS else v) for v in value]


def rounded_ln(x):
    getcontext().prec = LN_DIGITS
    return float(Decimal(x).ln())


def entropy_of(counts, ln):
    n = sum(counts)
    entropy = 0.0
    for k in counts:
        if k > 0:
            p = k / n
            entropy -= p * (ln(p) / math.log(2.0))
    return entropy


def entropies():
    """Two-class entropies, as _criterion.pyx sums them, with ln correctly rounded, at the pinned counts and wherever this
    host's libm log is not correctly rounded; scikit-learn's own impurity there follows that libm, not the rounded ln."""
    found = [[k, n - k] for n in range(2, ENTROPY_MAX_ROWS + 1) for k in range(1, n)]
    found = [counts for counts in found if entropy_of(counts, math.log) != entropy_of(counts, rounded_ln)]
    chosen = PINNED_ENTROPY_COUNTS + [counts for counts in found if counts not in PINNED_ENTROPY_COUNTS]
    out = [{"counts": counts, "impurity": entropy_of(counts, rounded_ln)} for counts in chosen]
    ENTROPY_OUT.write_text(json.dumps({"cases": out}) + "\n")


def sorts():
    arrays = [adversary(64), adversary(200), [float(rng.randrange(7)) for _ in range(300)], [float(k % 13) for k in range(97)]]
    out = []
    for values in arrays:
        sorted_values = np.array(values)
        indices = np.arange(len(values))
        _py_simultaneous_sort(sorted_values, indices, len(values), use_three_way_partition=True)
        out.append({"values": values, "indices": indices.tolist()})
    SORT_OUT.write_text(json.dumps({"cases": out}) + "\n")


generated()
seed_ties()
constants()
float32_edges()
settings()
small()
regression_order()
sorts()
entropies()
assert all(math.isfinite(v) for case in cases for v in case["tree"]["impurity"])
OUT.write_text(json.dumps({"cases": cases}, indent=1) + "\n")
print(f"wrote {len(cases)} cases to {OUT}")
