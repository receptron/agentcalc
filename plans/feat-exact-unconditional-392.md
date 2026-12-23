# feat: ECDF, LMOMENTS, BARNARD.TEST and BOSCHLOO.TEST (#392, part B)

## Goal

The rest of #392 after MANNKENDALL.TEST and JONCKHEERE.TEST: the empirical distribution function, sample
L-moments, and Barnard's and Boschloo's exact unconditional tests of a 2x2 table.

## Design

- `ECDF(values, [x], [confidence])`, scipy 1.18 `ecdf(sample).cdf`: distinct values with their probabilities, or
  `evaluate(x)`; the DKW band of statsmodels' `ECDF` (its `_conf_set`, with n the sample's size).
- `LMOMENTS(values, [n], [standardize])`, scipy `lmoment` with order 1..n: probability-weighted moments of the sorted
  sample, the shifted Legendre coefficients, ratios over l2 from the third. Orders capped, as higher ones cancel.
- `BARNARD.TEST` / `BOSCHLOO.TEST`, scipy `barnard_exact` / `boschloo_exact`, read as FISHER.TEST reads its table
  (`testOptions`, `DETAIL_SPILLS`). Tables ranked by Wald's statistic or Fisher's one-sided p-value (scipy's
  relative tie); the probability of the extreme region is a polynomial in π, summed per success total in logs, and
  maximised over a grid with each peak refined by the bounded method, where scipy uses shgo. The table count is
  capped.

## Ground truth

`tests/tools/generate_sample_shape_reference.py` (scipy pinned) → `tests/engine/fixtures/sample-shape-reference.json`,
checked by `tests/engine/test_sampleShapeReference.ts`; worked examples in `tests/engine/test_sampleShape.ts`.

## Files

- `src/engine/functions/ecdf-math.ts`, `lmoments-math.ts`, `exact-unconditional-math.ts`, `sample-shape.ts`;
  tests above; `docs/functions.md` (new section at the end, names in the Statistical list), `docs/ChangeLog.md`.
