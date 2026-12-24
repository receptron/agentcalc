# feat: MLP and MLP.PREDICT (part of #401)

## Goal

`MLP(known_x, known_y, hidden, initial_weights, [activation], [part], [task])` and
`MLP.PREDICT(known_x, known_y, hidden, initial_weights, [new_x], [activation], [output], [task])`: a multilayer
perceptron as scikit-learn 1.10's `MLPClassifier` / `MLPRegressor(solver="lbfgs")` trains it, from weights the caller
gives instead of scikit-learn's random draw, so a formula answers the same every time.

## Design (settled in one Codex consult)

- Port the unbounded path of SciPy 1.18.1's L-BFGS-B (`scipy/optimize/src/lbfgsb.c`, `_lbfgsb_py.py`) as
  `lbfgsb-math.ts`, reusing `dcsrch-math.ts` for the line search with SciPy's C rules for values that are not finite
  (passed through, NaN dropped by fmax / fmin) where the default bisects; the default, and the dense projected BFGS
  that uses it, stay as they are. The gradient norm is NaN as soon as one entry is, as projgr returns it.
  - Cauchy point x − g on an empty memory; otherwise formk's two Cholesky factors and subsm's compact-form solve.
  - lnsrlb's first step 1/‖d‖, then 1; at most twenty trials; a search that fails clears the memory and retries, and on
    an empty memory ends the run with x where the search started and the last value evaluated, as SciPy returns them.
  - Stops in SciPy's order: maxiter first (not converged), then gtol on max |g|, then the relative decrease.
  - matupd skips a pair whose curvature is below ε times the slope; formt's Cholesky failure clears the memory.
- `mlp-math.ts`: forward pass, loss (half mean squared error or log loss, clipped as scikit-learn clips), alpha 1e-4
  L2 penalty, backpropagated gradient, weights packed in `_pack`'s order. numpy's pairwise sum where one column is
  summed. Output layer identity, logistic or softmax.
- `mlp-table-math.ts`: hidden sizes (row or column, 1..256 units, at most 8 layers), starting weights (row or column, the
  network's exact count), the outcome coded as LabelBinarizer codes it (classes in `SORT`'s order, at least two),
  bounds, parts and the prediction layout as TREE lays it out.
- Bounds, checked before the weights are read, the outcome laid out or anything is trained; the prediction's spill size
  before inference, which runs in batches: at most 2^14 weights, and at most 2^28 weighted
  units over every evaluation L-BFGS-B may make (1 + 200 × 2 × 20), its memory's work and one pass per new point.
- Parts `"weights"` (default), `"loss"`, `"n_iter"`, `"converged"`; outputs `"predict"` (default), `"proba"`
  (`#VALUE!` for regression); task `"classification"` (default) or `"regression"`.

## Departures from scikit-learn (documented in docs/functions.md)

- Starting weights come from the caller; alpha, tol and max_iter are fixed at scikit-learn's defaults.
- Sums run in plain order where numpy calls BLAS, so a fit on a near-tie can stop at another iteration.
- A loss or weight that is not finite is `#NUM!`, and so is MLP.PREDICT's whole spill where an output is not finite.

## Files

- `src/engine/functions/lbfgsb-math.ts`, `mlp-math.ts`, `mlp-table-math.ts`, `mlp.ts`; registered in `index.ts`.
- `tests/tools/generate_mlp_reference.py`, `tests/engine/fixtures/mlp-reference.json`, `tests/engine/test_mlp.ts`.
- `docs/functions.md`, `docs/ChangeLog.md`, `THIRD_PARTY_NOTICES`.

## Tests

- Loss and gradient at the starting weights, and the trained weights, loss, iterations and convergence, against
  scikit-learn for every activation, both tasks, two and three classes and two hidden layers. Ordinary cases are kept
  only where a perturbed start stops at the same step and no prediction or ReLU input sits on a tie.
- Fits capped at max_iter 1, 2, 5 and 12, and a start already within tol.
- L-BFGS-B alone against SciPy: Rosenbrock's function stopped by maxiter, converging past the memory, and capped at
  its converging iteration; bowls whose gradient lies after a few calls, so that searches fail with a memory, the memory
  is cleared, a pair is skipped and the last search fails on an empty memory.
- Formula predictions and probabilities with text classes, every part, argument refusals and both bounds at their
  boundary.
