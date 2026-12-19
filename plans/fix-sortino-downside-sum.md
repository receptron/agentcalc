# fix: SORTINO's downside deviation loses small squares in its plain sum (#333)

## Problem

SORTINO's downside deviation, √(mean(min(r − t, 0)²)), summed its squared shortfalls with a plain sum on main's path
and on the in-range branch of #328's rescue. A plain sum drops every square below half the running sum's last unit, so
many small squares beside one large one were lost and, for the issue's example
`[1, -(2 ** -7), ...Array(16381).fill(-(2 ** -34))]`, the ratio differed between that order and its reverse.

Review of the first two attempts (a compensated sum, then a double-double quotient) showed the same rule failing at
each edge in turn: a lost midpoint bit, a shifted square that underflowed, a subnormal result rounded twice, and a
quotient mean / deviation that overflowed before √periods below 1 brought it back, or a deviation that dropped squares
and so crossed the overflow threshold early.

## Scope

- Fixed: SORTINO for finite returns, a finite target and finite periods above 0, the inputs #328's `mayRescue` admits.
- Widened: a grep of `src/` for downside, semideviation, upside, omega and lower partial moments finds no other
  function in this family; SORTINO is the only downside measure the engine has.
- Left out: other plain sums of squares (`sampleStdev` and its callers, #329; the ANOVA, regression and distance
  helpers) are centred spreads or residuals, a different rule with its own callers and tests. SORTINO's mean is still
  the engine's, so the ratio still depends on the order of the returns through the mean (`{1E16,1,-1E16}` against
  `{1E16,-1E16,1}`), and a mean that loses digits to cancellation keeps that error.

## Approach

- One exact rational, rounded once (`sortino-ratio-math.ts`, pure, on `exactRational.ts`). The ratio's square is
  mean² · periods · n / Σs²: the squared shortfalls are summed exactly as BigInt units (`downsideSquares`), periods is
  exact, and `nearestRootOf` rounds the root once, ties to even, subnormal answers and overflow included. Nothing is
  rounded before the answer, so no quotient overflows or underflows on the way and finite or `#NUM!` follows the
  exact value of the engine's mean · √(periods · n / Σs²).
- The mean follows #328's rule: a finite `sampleMean`, including zero (whose sign, a −0 included, is the answer's),
  where the plain mean square is finite and nonzero, so answers there keep main's mean; otherwise the exact sum over
  n. The computed excesses must be finite, as `mayRescue` requires.
- Main's value is kept only on main's path: inputs `mayRescue` rejects answer only errors (`#DIV/0!` or `#NUM!`), so
  `plainSortino` keeps main's arithmetic and its error precedence. On the rescue path an empty series stays `#NUM!` and
  no shortfall at all stays `#DIV/0!`; plain 0, ∞ or NaN mean squares are no longer sentinels there, as the exact sum
  makes the shifted rescue unnecessary.
- `downside-deviation-math.ts` and #328's shifted branch are removed with the tests of that function; #328's SORTINO
  answers are pinned through `sortinoRatio` in its own suite and still pass.
- The comments on `plainSharpe` and `plainSortino`, and #328's plan, no longer call main's path verbatim.

## Contract and band

- Contract: the ratio is the double nearest the engine's mean · √(periods · n / Σs²), one rounding, under no range
  assumption. Against the fully exact ratio it differs only by the engine mean's own rounding.
- Class: finite or `#NUM!` follows the engine-mean ratio exactly; the test checks it, both sides of the threshold at
  each tested periods, on the plain-mean path, from each input squared, with no stored distance.
- Band (conditional): agreement with the fully exact ratio outside `BAND_UNITS` holds only where the engine's mean
  rounds within that band. A plain mean can drop terms by more, so this is checked for the pinned near-overflow series
  only. The dropped-gains snapshot records a series where it does not hold; the `{1E308,-0.1}` snapshot at periods
  0.01 is a separate class change, main's premature quotient overflow, where the answer agrees with the fully exact
  ratio far below the threshold.

## Verification

- Pins (`tests/engine/test_sortinoDownsideSum.ts`, values from `tests/tools/generate_sortino_downside_sum_reference.py`):
  the issue case and generated large-beside-small series in both orders against the fully exact ratio; Codex's
  mean-square cases, the near-overflow cases at periods 0.25 and 4, the non-square-periods case, the shifted-shortfall
  case, the correction-overflow case and a plain-mean quotient that underflowed before periods above 1 against the generator's engine-mean values.
- Oracle: the mean square equals the BigInt oracle in `exactDyadic.ts` over every ordered triple of −i/10 and over
  generated series across the double range, subnormals included; the exact sum of squares is equal under any order.
- Contract: checked exactly, squared, over the triples and over generated series at square and non-square periods.
- Class: generated near-threshold series at periods below 1, non-square and above, on the plain-mean path, covering
  both sides at each periods; a number is required on the finite side. The nearest-double check uses the midpoints to
  both neighbours and rejects the odd double at a tie; a test shows the half-unit check it replaces accepting both.
- Break-verify: rounding the squares before the sum, working the ratio in doubles, rounding periods through its root,
  dropping #328's mean rule, or replacing main's zero test on the plain path each fails at least one test.
- Differential: main's `risk-metrics-math.ts` and `downside-deviation-math.ts` (import paths only rewritten) beside
  the new code over triples and generated ordinary, mixed-scale, large-beside-small and edge inputs, and a separate
  near-threshold sample. In those samples class changes occurred only near the threshold, each where main's class
  disagreed with the exact ratio; this is a measured sample, not a bound, and the dropped-gains snapshot shows a class
  change where the fully exact ratio disagrees with the engine-mean one.
