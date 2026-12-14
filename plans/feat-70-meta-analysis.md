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
- **PM**: the root of the estimating equation, which falls as τ² grows: `#NUM!` if it is still above 0 at the
  largest double, else bracketed between two powers of two a factor of 2 apart by a binary search over the
  exponents, then Brent inside that bracket (over a bracket as wide as Σ(y − ȳ)²/(k − 1) the root can sit in a
  sliver and Brent runs out of steps). combine_effects stops within atol 1e-5 of the equation's value; run tighter its step can overshoot and
  reset τ² to 0, so the generator finds the root with brentq and has combine_effects compute everything else
  from it.
- **Pairing**: effects and variances as AVERAGE.WEIGHTED pairs a value and a weight: same shape or `#VALUE!`,
  an error cell its error, a row where either is not a number left out. Labels the same shape; without them
  studies are numbered from 1.
- **Errors**: a variance at or below 0 `#NUM!` (checked first); fewer than two studies `#DIV/0!`; an unknown
  method `#VALUE!`. A cell past the largest number is `#NUM!`; Q past it makes p, I², τ² and the random rows
  `#NUM!`.
- **Numerics**: weights are taken over the largest, vmin/vᵢ, so none overflows; the mean is the heaviest study's
  effect plus Σ shareᵢ·(yᵢ − it), so equal effects give it exactly and a light far study cannot cancel the heavy
  one; Q is Σ(((yᵢ − origin) − offset)/√vᵢ)², its residuals taken before the mean is rounded (a mean between two
  doubles would otherwise double Q), never negative and with no square of a deviation formed alone; the
  standard error √(vmin/Σ(vmin/vᵢ)) and DL's (Q − (k − 1))·vmin/spread are rounded once from exact fractions, so
  subnormal variances keep their digits; DL's Σw − Σw²/Σw is Σwᵢ·Σⱼ≠ᵢwⱼ/Σw with the companions' totals from
  running sums on either side, so a dominant study does not cancel it away; variances raised by τ² are halved,
  in units of 2, where the sum would pass the largest number.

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
