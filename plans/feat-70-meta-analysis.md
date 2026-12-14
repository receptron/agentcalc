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
- **Numerics**: exact (Codex round 3 replaced weights rounded to a fixed number of bits, which lost a raised
  variance's change at the far ends of the range). Effects, variances and τ² are whole numbers (or, for τ²,
  fractions) of 2^−1074, and Σ1/dᵢ, ΣEᵢ/dᵢ and ΣEᵢ²/dᵢ (dᵢ = V + T) are exact fractions sharing one
  denominator, added in pairs with each dᵢ's powers of two taken out first, so a denominator costs its
  significand's bits (`inverse-sums-math.ts`). The mean, Q = ΣwE² − (ΣwE)²/Σw, I², DL's τ² and 1/Σw are exact
  fractions of those, each rounded once. A share is bracketed from 1/Σ carried 128 binary digits, exactly only
  where the bracket's ends round apart. Every interval end, the studies' and the pooled ones, is the exact
  centre ± z·√s with √s bracketed at a precision raised until both ends of the bracket round alike
  (`exact-interval-math.ts`), so a mean between two doubles is not rounded before its ends are.
- **τ² the random rows pool at**: DL's exact τ² rounded to 117 significant binary digits, 64 past a double's
  (its exact fraction has a denominator as long as all the weights together, which would make every weight as
  long); PM's the double shown, its root being irrational in general, as combine_effects pools at its own τ².
- **PM search**: the equation's exact sign at every τ² decides; a double handed to Brent never underflows to 0.
  The bracket gallops over powers of two out from the largest variance's, since a τ² far from the variances
  makes every exact weight long, and reaches the largest double only when the root is that far. Brent's answer
  is then moved to the double nearest the root by the equation's sign at the midpoints to its neighbours (on a
  midpoint, ties to even).

## Declined / limits

- A compensated (Neumaier) sum for the mean (Codex round 1): superseded by the exact sums.
- HKSJ (estimated-scale) intervals and t-based intervals: not asked for.
## Files

- `src/engine/functions/meta-pooling-math.ts`: pooling, Q, DL and PM (pure).
- `src/engine/functions/inverse-sums-math.ts`: exact Σcᵢ/dᵢ over a shared odd denominator (pure).
- `src/engine/functions/exact-interval-math.ts`: an interval end rounded once (pure).
- `tests/engine/test_exactSums.ts`: both against slow references, generated (`EXACT_SUMS_SEED`).
- `src/engine/functions/meta-analysis-math.ts`: pairing and the table (pure).
- `src/engine/functions/meta-analysis.ts`: handler and registration; `weightedTable`, `firstError`, `sameShape`
  exported from the AVERAGE.WEIGHTED modules for it.
- `tests/tools/generate_meta_analysis_reference.py` (uv, pinned) writes `tests/engine/fixtures/meta-analysis-reference.json`.
- `tests/engine/test_metaAnalysis.ts`: fixture through the rule and the spill, arguments and errors, double-range
  edges, and generated properties (`META_SEED`).
- `docs/functions.md`: Statistical list and a paragraph.
