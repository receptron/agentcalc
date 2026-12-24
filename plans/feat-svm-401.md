# feat: SVM and SVM.PREDICT (closes #401)

## Goal

`SVM(known_x, known_y, [kernel], [C], [gamma], [part], [task])` and
`SVM.PREDICT(known_x, known_y, [new_x], [kernel], [C], [gamma], [output], [task])`: a support vector machine as
scikit-learn 1.10's `SVC` / `SVR` trains it through its copy of LIBSVM, kernels rbf, linear and poly, classification
and regression.

## Design (settled in one Codex consult)

- `svm-solver-math.ts`: LIBSVM's `Solver` step for step: WSS3 with its last-candidate-wins comparisons, TAU, the
  clipping of both sign cases, G and Ḡ updates, shrinking every min(l, 1000) iterations, one unshrink near the stop,
  gradient reconstruction by the cheaper loop, swaps, and rho from the free variables or the middle of the bounds (compared as LIBSVM's `min`/`max`, so a
  NaN bound gives way to a later finite one).
  Shrinking changes the iterates, so it is ported, not dropped. `2*Q_i[j]` in both updates is formed in float, as
  LIBSVM forms it.
- `svm-kernel-math.ts`: the Gram matrix built once and held in float32 (LIBSVM's Qfloat cache; the LRU cache changes
  cost, never values); the diagonal in double; training rbf in the norm form, prediction rbf over differences; poly by
  `powi`; gamma "scale" from numpy's variance over every entry (1 when it is 0), "auto" 1 / columns.
- `svm-math.ts`: one-vs-one over the classes in order, each pair's rows grouped by class, the first class positive;
  ε-SVR over 2n variables; the model in LIBSVM's layout; decision values, votes (first class of most votes), and
  scikit-learn's `_ovr_decision_function`. Pairs are solved one at a time, stopping at the first that runs out; each
  keeps its coefficients in a typed array, so training storage grows with (classes − 1) × rows.
- `svm-table-math.ts`: parts `"support"` (default), `"support_vectors"`, `"dual_coef"`, `"intercept"`, `"n_support"`,
  `"n_iter"`, with scikit-learn's sign flip for two classes; outputs `"predict"` (default) and `"decision"`
  (`#VALUE!` for regression); `#CALC!` for an empty list of support vectors.
- Bounds: at most 2^11 rows (the Gram matrix is held whole); the Gram matrix and the prediction each within 2^28 work
  units, checked before training, with the classes counted as the fit codes them; the solver charged per kernel entry
  read and variable scanned (every scan, rho and reconstruction included) against what is left,
  `#NUM!` when it runs out, which SMO cannot know in advance. A prediction is charged for its kernels, its walk over
  every pair's support (rows × (classes − 1)) and its one-vs-rest terms; its spill size is checked before inference,
  and a decision or one-vs-rest score that is not finite makes the whole spill `#NUM!`. Points are decoded one at a time, stopping at the first such point.

## Departures from scikit-learn (documented in docs/functions.md)

- Dot products added left to right; the generator checks every product the fixture takes equals BLAS's.
- No `coef_` (MMULT of dual_coef and support_vectors for two classes), no probabilities (deprecated in scikit-learn 1.9),
  no weights, iteration cap or other settings; degree 3, coef0 0, epsilon 0.1 and tol 0.001 fixed.
- Classes in `SORT`'s order and identity.

## Tests

- `tests/tools/generate_svm_reference.py`: every kernel × two classes, three classes, regression × three settings of C
  and gamma, kept only where stable (x moved by 1e-12 keeps the support and iterations, no new point's pair decision
  within 1e-6 of 0, no vote tie); named edges: many shrinks, a vote tie broken differently by votes and one-vs-rest,
  every support vector at its bound, a constant target, x with no spread, gamma 0, poly with "auto" for regression.
- `tests/engine/test_svm.ts`: gamma exactly, support, counts and iterations exactly, coefficients, intercepts,
  predictions and decisions to 1e-9 through the formulas; text classes; arguments, refusals and bounds.

## Files

- `src/engine/functions/svm-solver-math.ts`, `svm-kernel-math.ts`, `svm-math.ts`, `svm-table-math.ts`, `svm.ts`;
  registered in `index.ts`.
- `tests/tools/generate_svm_reference.py`, `tests/engine/fixtures/svm-reference.json`, `tests/engine/test_svm.ts`.
- `docs/functions.md`, `docs/ChangeLog.md`, `THIRD_PARTY_NOTICES`.
