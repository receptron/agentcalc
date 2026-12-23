# Decision tree: TREE and TREE.PREDICT (#400)

## Goal

Add `TREE(known_x, known_y, [max_depth], [min_leaf], [criterion], [part], [seed])` and
`TREE.PREDICT(known_x, known_y, [new_x], [max_depth], [min_leaf], [criterion], [output], [seed])`, matching scikit-learn 1.10's
`DecisionTreeClassifier` / `DecisionTreeRegressor(criterion, max_depth, min_samples_leaf, random_state=seed)` node for node (entropy aside on platforms whose libm log is not correctly rounded).

## Decisions (Codex consult)

- Seed last in both, default 0 (as KMEANS and MCD); TREE.PREDICT refits from the same arguments, new_x third (as LDA).
- The task follows the criterion alone: "gini" (default, numeric labels included), "entropy" and "log_loss" classify;
  "squared_error" and "friedman_mse" (sklearn maps it to squared_error) regress. absolute_error and poisson are left out.
- Parts: "rules" (default; one row per leaf: node, path text, samples, impurity, prediction), "nodes" (sklearn's tree_ arrays),
  "importance". Outputs: "predict" (default), "proba" (classification only), "leaf" (apply). Features x1, x2, ….
- max_depth whole from 1 (unlimited when left out); min_leaf whole from 1 or a share in (0, 1) rounded up; seed 0 to 2^32 − 1.
- Ties: reproduce sklearn rather than declare a rule. The splitter's xorshift draw (seeded from numpy's RandomState(seed)),
  the constant-feature bookkeeping carried between nodes, sklearn's introsort of each feature, its forward/reverse sum
  updates and its float32 X are all reproduced, so features of equal improvement resolve as sklearn resolves them.
- Entropy's ln is the correctly rounded one (double-double log). V8's Math.log and macOS's libm can each be an ulp off, so
  scikit-learn on macOS can break an entropy near-tie differently; that platform difference is documented, not matched.
- A fit refuses (#NUM!) when classes × the most nodes its rows, max_depth and min_leaf allow would pass a fixed budget, and the rules walk refuses (#VALUE!) as soon as
  one path passes a cell's length, so neither builds what it cannot return.
- Each threshold tried reads every class's count, as scikit-learn's does, so the fit charges the class count per threshold
  against a fixed work limit and refuses (#NUM!) once it is spent: many classes over many distinct x is quadratic.
  Each node sorts its rows once per feature drawn, so the rows sorted have a limit of their own: a deep tree over
  repeated values sorts the same rows at every level. Entropy's distinct logs, each a double-double log, are limited
  too, and TREE.PREDICT refuses before walking when its points times the deepest leaf pass a walk limit.

## Files

- `src/engine/functions/tree-sort-math.ts`: sklearn's simultaneous introsort.
- `src/engine/functions/tree-criterion-math.ts`: Gini, entropy, squared error.
- `src/engine/functions/tree-split-math.ts`: the best splitter.
- `src/engine/functions/tree-math.ts`: the depth-first builder, apply, feature importances.
- `src/engine/functions/tree-table-math.ts`: the parts and outputs.
- `src/engine/functions/tree.ts`: argument reading and registration.
- `tests/tools/generate_tree_reference.py`, `tests/engine/fixtures/tree-reference.json`, `tests/engine/test_tree.ts`.
- `docs/functions.md`, `docs/ChangeLog.md`.

## Tests

- Each fixture case checks the whole tree (children, feature, threshold, samples, depth, impurity, value) exactly, the
  importances, apply, and through the formulas the three parts and three outputs.
- Cases cover seed-dependent duplicate columns, XOR, constant columns at and below the root, float32 collapse,
  near-constant columns, fractional and whole min_leaf, max_depth, one row, one class, text and fractional labels,
  regression with large offsets around the insertion-sort limit, and a 400-row table.
