# Gaussian mixture: GAUSSIAN.MIXTURE (#401, part 1 of 3)

## Goal

Add `GAUSSIAN.MIXTURE(data, k, [covariance], [part], [seed])`, fitted as scikit-learn 1.10's
`GaussianMixture(n_components=k, covariance_type, init_params="kmeans", random_state=seed)` with its other defaults.
MLP and SVM follow in their own PRs.

## Decisions (Codex consult)

- Seed last, default 0, read as KMEANS reads it; no starting-centres argument (means_init is a different contract).
- Parts: "labels" (default, `predict`), "proba", "means", "covariances" (full stacked as k blocks of d × d, tied d × d,
  diag k × d, spherical k × 1), "weights", "bic", "aic", "score" (mean log-likelihood, not a total), "converged", "n_iter".
- The k-means start reproduces `KMeans(k, n_init=1)` inside GaussianMixture: the rows centred, k-means++ from the shared
  RandomState, Lloyd with tol 1e-4 × mean squared norm ÷ width, scikit-learn's empty-cluster rules (skip relocating when
  every row sits on its centre; an empty cluster takes the largest cluster's centre as `_average_centers` leaves it).
  `lloyd` takes these as rules; KMEANS keeps its own (tol 0, always relocate), unchanged.
- EM follows sklearn term by term per covariance type: nk + 10ε, weights ÷ n at the start and ÷ Σnk after, the
  precision factor (L⁻¹)ᵀ, sklearn's `_logsumexp`, convergence on the E-step's mean log-likelihood change < 1e-3,
  the last M-step's parameters kept at max_iter, then a final E-step.
- Errors: fewer than two rows, k outside 1..rows, a covariance not positive definite, an answer not finite: #NUM!.
  k may pass the distinct rows.
- Limit: the worst-case work (k-means++ and every Lloyd iteration, every EM iteration) is planned before fitting and
  refused past a fixed budget; "proba" checks the layout cap before fitting. The budget is larger than the consult's
  first suggestion, which refused ordinary tables of a few thousand rows.

## Files

- `src/engine/functions/gaussian-mixture-covariance-math.ts`, `gaussian-mixture-math.ts`, `gaussian-mixture-table-math.ts`,
  `gaussian-mixture.ts`; `kmeans-math.ts` (tolerance and sklearn empty-cluster rules as an option).
- `tests/tools/generate_gaussian_mixture_reference.py`, `tests/engine/fixtures/gaussian-mixture-reference.json`,
  `tests/engine/test_gaussianMixture.ts`.
- `docs/functions.md`, `docs/ChangeLog.md`, `THIRD_PARTY_NOTICES`.

## Tests

- Every part of every fixture case through the formula: labels, converged and n_iter exactly, the rest to a relative
  tolerance. The generator keeps an ordinary case only where neither the stop nor a label sits on a near-tie.
- Cases stopped by a small max_iter (through `fitMixture`'s iteration parameter), duplicates past k's distinct rows,
  and KMeans fits pinning the empty-cluster placement.
- Argument refusals and their order, the work limit at its boundary, the layout cap, non-positive-definite factors.
- KMEANS's unchanged behaviour: old and new `lloyd` and `kMeansPlusPlus` run side by side over generated inputs.
