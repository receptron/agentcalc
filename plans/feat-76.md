# feat: SCALE, POLYFEATURES, SPLINEFEATURES and KFOLD (#76)

scikit-learn's preprocessing an agent reaches for before LINEST, LOGIT or KNN. Ground truth: scikit-learn 1.10.0
(numpy 2.5.5, scipy 1.18.1) through `uv run`, only to write test fixtures.

## Split into two PRs (decided)

The issue is four functions with no shared rule. Taken as the recommended option and approved by the coordinator:

1. **SCALE** with all its methods — "Part of #76".
2. **POLYFEATURES, SPLINEFEATURES and KFOLD** — "Fixes #76".

## PR 1: SCALE(data, method, [range])

- Rows read as PCA reads them (`completeRows`): fitted on the complete rows, a row left out answers blank.
- Methods, each column fitted on its own and transformed (`fit_transform`):
  - `minmax` — MinMaxScaler(feature_range = range, default {0,1}); low ≥ high is #NUM!.
  - `maxabs` — MaxAbsScaler.
  - `robust` — RobustScaler(quantile_range = range, default {25,75}); outside 0 ≤ low ≤ high ≤ 100 is #NUM!.
  - `quantile` / `quantile_normal` — QuantileTransformer(output_distribution uniform / normal).
- A range given to maxabs or a quantile method, or not exactly two numbers, is #VALUE!.
- Rules: `scale-math.ts` (scalers, numpy's nanmedian, scikit-learn's ten-epsilon zero scale), `quantile-scale-math.ts`,
  `numpy-interp-math.ts` (np.interp ported step for step, the search guess carried from point to point, so NaN
  quantiles from an overflowing column answer as numpy does). `quantile-math.ts` gains `sortedQuantile` so the 1000
  quantiles sort the column once.

### Decisions

- **n_quantiles is not capped at the rows.** The issue says scikit-learn caps it; 1.10.0 does not (`n_quantiles_`
  stays 1000 with 5 rows, checked). The pinned reference wins: 1000 quantiles always.
- **No subsampling.** QuantileTransformer's default `subsample=10_000` draws rows unseeded from a taller table; SCALE
  uses every row (`subsample=None`), identical below 10,000 rows and deterministic above.
- **quantile_normal's Φ⁻¹** is the engine's `normalQuantile`, not scipy's ndtri bit for bit: compared within 1e-12.
  Every other method is compared exactly.
- **numpy's nanmedian** below 600 rows halves the middle value doubled (masked median), so a middle value past
  half the largest number overflows as in numpy; ported as such.
- An infinite or NaN answer is #NUM! in its cell.

### Tests

- `tests/tools/generate_scale_reference.py` writes `scale-reference.json` (heights across 600 rows and 1000
  quantiles; ties, constant, sub-epsilon and huge columns) and `numpy-interp-reference.json` (repeated and NaN knots).
- `tests/engine/test_scale.ts`: fixtures through the rule and a sheet, argument errors, and seeded properties
  (order kept, each method's ends, constant columns) rerun with `SCALE_SEED`.

## PR 2: POLYFEATURES, SPLINEFEATURES, KFOLD

### Design

- `polynomial-features-math.ts`: the columns in `PolynomialFeatures._combinations` order, named as
  `get_feature_names_out` names them, and each row's products built the way the dense `transform` builds them:
  each degree's block is the previous degree's terms times one feature, including the interaction-only `break`.
- `numpy-linspace-math.ts`: numpy 2.5.5's `linspace` over vectors. It decides `y * step` or `y / div * delta`
  for all columns at once, so a constant column changes how its neighbours' knots are spaced.
- `spline-features-math.ts`: `SplineTransformer`'s uniform knots, extended by `degree` either side. scipy
  1.18.1's `_find_interval` and `_deBoor_D` are ported step for step, and each column is summed against the
  identity coefficients as `_evaluate_spline` sums it. extrapolation="constant" leaves zeros outside the
  fitted range; that happens only when overflow turns the knots to NaN.
- `kfold-math.ts`: `KFold`'s fold sizes. The shuffle is the engine's existing `permutation` over
  `mersenneTwister(seed)`, i.e. `RandomState(seed).shuffle`.

### Decisions (recommended options, recorded)

- KFOLD numbers folds 1 to k (accepted by the coordinator). The seed is read as SAMPLE reads one: truncated,
  from 0 to 2^32 − 1. When it is left out, the rows are not shuffled (`shuffle=False`).
- A count that is not a whole number (degree, n_knots, n, k) is `#NUM!`, where scikit-learn raises.
- POLYFEATURES answers a header row (`1`, `x0`, `x0^2`, `x0 x1`), as the issue asks. With interaction_only,
  a degree above the column count is cut to it, since those degrees add no column.
- SPLINEFEATURES takes a table, as scikit-learn does, with each column's block side by side and no header.
  n_knots and degree are required, as the issue's signature has them.
- Rows are read as PCA reads them. A non-finite product is `#NUM!`.

### Tests

`tests/tools/generate_features_reference.py` writes the fixtures, and `tests/engine/test_features.ts` checks:
- every fixture, exactly, through the rule and through a sheet;
- linspace vectors directly;
- the argument errors in their documented order, and the reading of each argument;
- seeded properties (`FEATURES_SEED`): each polynomial column equals the product its name gives; each varying
  column's splines are non-negative and sum to 1; fold sizes match the n // k rule.
