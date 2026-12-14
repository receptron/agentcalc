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
- **PM**: the double nearest the root of the estimating equation, which falls as τ² grows, or 0 when the
  equation is not above 0 at 0; `#NUM!` if it is still above 0 at the largest double. Found by the equation's
  exact sign alone (`falling-root-math.ts`): galloping over powers of two out from the largest variance's
  (a τ² far from the variances makes every exact weight long), then halving the doubles between, ordered as
  their bit patterns, down to two adjacent ones, and rounding by the sign at the halfway point between them
  (on it, ties to even). A root past the largest double rounds to it short of halfway to 2^1024, as any
  result does, and is `#NUM!` from there, for PM, DL's τ² and Q alike (Codex round 5). Nothing underflows, stalls or runs out of steps, and the count of signs is bounded.
  (Codex round 4 replaced Brent, whose interpolation underflowed on tiny brackets and whose double-valued
  equation could underflow to a false 0.) combine_effects stops within atol 1e-5 of the equation's value; run
  tighter its step can overshoot and reset τ² to 0, so the generator finds the root with brentq and has
  combine_effects compute everything else from it.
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
  significand's bits, and terms sharing a denominator are added first (`inverse-sums-math.ts`). Q = ΣwE² − (ΣwE)²/Σw, I² and DL's τ² are exact fractions of
  those, each rounded once.
- **Pooled cells** (`pooled-cells-math.ts`): at 0 (fixed) and at PM's double the mean, 1/Σw and the shares are
  exact. DL's τ² is an exact fraction whose denominator is as long as all the weights together, so pooling at
  it directly would make every weight as long: it is bracketed between two fractions over a power of two, and
  since every weight falls as τ² grows, Σw and the sums of the effects above and below 0 are each bounded by
  their values at the bracket's ends, which bound every cell. The bracket is narrowed until each cell's bounds
  round alike, so a cancellation in the random mean is kept (Codex round 4). Only a cell exactly on a halfway
  point gets past the narrowest bracket; there the cells are pooled at τ² in lowest terms, and where that would
  multiply more digits than a fixed budget (a BigInt has a limit; Codex round 5) the random rows are `#NUM!`:
  nothing short of the exact sums tells a tie from a value just beside it (Codex round 6). Only many studies
  with distinct variances and a mean within a vanishing distance of a halfway point reach it. PM pools at the double shown, its root being irrational in general, as combine_effects pools at
  its own τ².
- **Shares** are bracketed from 1/Σ carried a fixed number of binary digits, divided in full only where the
  bracket straddles a rounding point (`nearestQuotients`).
- **Interval ends** (`exact-interval-math.ts`), the studies' and the pooled ones: the exact centre ± z·√s, √s
  bracketed so finely that the ends round to one double or two adjacent ones; then the end's side of the
  halfway point between them (half a unit, between two subnormals) is decided exactly by squares, a tie going
  to the even one. A mean between two
  doubles is not rounded before its ends are.
- **Critical value**: statsmodels' `norm.isf(0.025)` at the pinned scipy, written as a constant: it is not the
  double `normalQuantile` gives, and an interval end on a halfway point or on 0 rounds as statsmodels' only with
  statsmodels' value (Codex round 6).
- **Size**: more distinct variances than `MAX_DISTINCT_VARIANCES` is `#NUM!`: the exact sums multiply one
  denominator per distinct variance, and past it the products near a string's and a BigInt's limits (Codex
  round 7). Equal variances share a denominator and do not count twice.
- **Argument order**: an error in effects or variances (or their two shapes) answers before the method is read;
  labels are read as cells, a blank label spilling blank (Codex round 7).
- **Cost**: grows with the studies times the bits of the variances' significands, and PM costs one exact sum
  per sign; time `tsx` on generated studies to see it. No cap.

## Declined / limits

- A compensated (Neumaier) sum for the mean (Codex round 1): superseded by the exact sums.
- HKSJ (estimated-scale) intervals and t-based intervals: not asked for.
## Files

- `src/engine/functions/meta-pooling-math.ts`: pooling, Q, DL and PM (pure).
- `src/engine/functions/inverse-sums-math.ts`: exact Σcᵢ/dᵢ over a shared odd denominator (pure).
- `src/engine/functions/exact-interval-math.ts`: an interval end rounded once (pure).
- `src/engine/functions/falling-root-math.ts`: the double nearest a falling function's root by exact signs (pure).
- `src/engine/functions/pooled-cells-math.ts`: the pooled rows' cells, exact or bracketed (pure).
- `src/engine/functions/double-bits-math.ts`: a double's bit pattern and back (pure).
- `tests/engine/test_exactSums.ts`: the sums, quotients, interval ends and root search against slow
  references, generated (`EXACT_SUMS_SEED`).
- `tests/engine/test_pooledCells.ts`: DL's bracketed cells against pooling at the exact fraction, generated
  (`POOLED_CELLS_SEED`).
- `tests/engine/test_metaAnalysisArguments.ts`: error order, labels, missing sheets and the size cap, spilled
  beside the studies in `tests/engine/metaAnalysisSheet.ts`.
- `src/engine/functions/meta-analysis-math.ts`: pairing and the table (pure).
- `src/engine/functions/meta-analysis.ts`: handler and registration; `weightedTable`, `firstError`, `sameShape`
  exported from the AVERAGE.WEIGHTED modules for it.
- `tests/tools/generate_meta_analysis_reference.py` (uv, pinned) writes `tests/engine/fixtures/meta-analysis-reference.json`.
- `tests/engine/test_metaAnalysis.ts`: fixture through the rule and the spill, arguments and errors, double-range
  edges, and generated properties (`META_SEED`).
- `docs/functions.md`: Statistical list and a paragraph.
