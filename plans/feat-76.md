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

To be planned in this file when PR 1 is merged.
