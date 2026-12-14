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
  method `#VALUE!`. A cell is `#NUM!` only where its own value passes the largest number; p for such a Q is 0,
  and τ² past it (or PM's root past it) makes the random rows `#NUM!`.
- **Numerics**: exact. Effects and variances are whole numbers of 2^−1074, and each weight 1/(v + τ²) is the
  integer nearest 2^(1074 + 1152)/(V + T), so even a variance near the largest double has a weight 2^128 steps
  wide. ΣW, ΣW·E, the mean, the shares, the standard error, Q = ΣWᵢ(EᵢΣW − ΣW·E)²/(ΣW)², I², and DL's τ² (with
  Σw − Σw²/Σw = ((ΣW)² − ΣWᵢ²)/ΣW) are exact fractions over those integers, each rounded to a double once.
  Nothing is lost to cancellation (a far light study beside a heavy one, effects that cancel), to a mean between
  two doubles, to underflow (a weight or a subnormal variance) or to overflow (a raised variance). PM's equation
  has its true sign at every τ², so the search cannot stop on a rounding zero, and Brent stops on two adjacent
  doubles, subnormal ones included. The cost is linear in the studies.

## Declined / limits

- A compensated (Neumaier) sum for the mean (Codex round 1): superseded by the exact sums.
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
