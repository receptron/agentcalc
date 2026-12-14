# META.ANALYSIS: fixed and random effects (#70)

## Goal

`META.ANALYSIS(effects, variances, [method], [labels])` pools effect sizes the sheet already computes
(COHEN.D, HEDGES.G, a log ODDSRATIO, …) by inverse-variance weights, as statsmodels 0.15.0
`stats.meta_analysis.combine_effects` with `use_t=False`, `alpha=0.05`. Not an Excel function.

## Table

Header `study, effect, lower, upper, weight_fixed, weight_random`; then one row per study (label, effect,
effect ± z·√v, its share of the fixed and the random weights), so a forest plot can be drawn from those rows;
then `fixed` and `random` (pooled effect and its 95% interval; the other weight column blank); then `Q`,
`df`, `pval` (Q's chi-square upper tail), `I2 (%)` and `tau2`, each a label and a value.

## Decisions

- **Method**: `"dl"` (DerSimonian-Laird) or `"pm"` (Paule-Mandel), any case; `"dl"` by default, as the issue's
  example and most meta-analysis software. combine_effects' own default is its iterated PM.
- **Truncation**: a negative DL τ² is 0 and I² below 0 is 0. combine_effects keeps both negative (the issue
  said it truncates; it does not). Truncating is the DerSimonian-Laird convention the issue asks for.
- **PM**: the root of the estimating equation by Brent, in [0, Σ(y − ȳ)²/(k − 1)] (the root is below that
  bound since every weight is below 1/τ²), the bound doubled while rounding leaves the equation above 0 there.
  combine_effects stops within atol 1e-5 of the equation's value; run tighter its step can overshoot and
  reset τ² to 0, so the generator finds the root with brentq and has combine_effects compute everything else
  from it.
- **Pairing**: effects and variances as AVERAGE.WEIGHTED pairs a value and a weight: same shape or `#VALUE!`,
  an error cell its error, a row where either is not a number left out. Labels the same shape; without them
  studies are numbered from 1.
- **Errors**: a variance at or below 0 `#NUM!` (checked first); fewer than two studies `#DIV/0!`; an unknown
  method `#VALUE!`. A cell past the largest number is `#NUM!`; Q past it makes p, I², τ² and the random rows
  `#NUM!`.
- **Numerics**: weights are taken over the largest, vmin/vᵢ, so none overflows; Q is Σ((yᵢ − ȳ)/√vᵢ)², never
  negative and with no square of a deviation formed alone; the mean is taken from the first effect, so equal
  effects give it exactly and Q exactly 0; DL's Σw − Σw²/Σw is Σwᵢ·Σⱼ≠ᵢwⱼ/Σw with the companions' totals from
  running sums on either side, so a dominant study does not cancel it away.

## Declined / limits

- A DL τ² loses precision when one study weighs more than about 2¹⁰²² times another (that share is subnormal)
  and is `#NUM!` when every other share underflows. Getting it would need each weight carried with its own
  exponent; combine_effects overflows long before either.
- HKSJ (estimated-scale) intervals and t-based intervals: not asked for.

## Files

- `src/engine/functions/meta-pooling-math.ts`: pooling, Q, DL and PM (pure).
- `src/engine/functions/meta-analysis-math.ts`: pairing and the table (pure).
- `src/engine/functions/meta-analysis.ts`: handler and registration; `weightedTable`, `firstError`, `sameShape`
  exported from the AVERAGE.WEIGHTED modules for it.
- `tests/tools/generate_meta_analysis_reference.py` (uv, pinned) writes `tests/engine/fixtures/meta-analysis-reference.json`.
- `tests/engine/test_metaAnalysis.ts`: fixture through the rule and the spill, arguments and errors, double-range
  edges, and generated properties (`META_SEED`).
- `docs/functions.md`: Statistical list and a paragraph.
