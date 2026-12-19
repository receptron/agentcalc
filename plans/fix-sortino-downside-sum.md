# fix: SORTINO's downside deviation loses small squares in its plain sum (#333)

## Problem

SORTINO's downside deviation, √(mean(min(r − t, 0)²)), summed its squared shortfalls with a plain sum on main's path
(`plainSortino`) and on the in-range branch of `scaledDownsideDeviation`. A plain sum drops every square below half
the running sum's last unit, so many small squares beside one large one were lost and the answer depended on the
order of the returns: over `[1, -(2 ** -7), ...Array(16381).fill(-(2 ** -34))]` the ratio differed between that order
and its reverse. #328's rescue path already summed its shifted squares compensated, so the same series answered
differently with an overflowing value in it and without.

## Scope

- Fixed: the mean of SORTINO's squared shortfalls, on every path. Main's path, the rescue's in-range branch and the
  rescue's shifted branch now share one rule, `downsideMeanSquare`.
- Widened: a grep of `src/` for downside, semideviation, upside, omega and lower partial moments finds no other
  function in this family; SORTINO is the only downside measure the engine has.
- Left out: other plain sums of squares (`sampleStdev` and its callers, #329, in parallel; the ANOVA, regression and
  distance helpers) are centred spreads or residuals, a different rule with its own callers and tests. SORTINO's
  mean is still main's `sampleMean`, a plain sum, so a series whose mean loses digits to cancellation keeps that
  error; the fix is to the downside deviation only.

## Approach

- `downsideMeanSquare` (new, `downside-mean-square-math.ts`, pure): the squares of `min(x, 0)` summed with the
  existing `compensatedSum` (Neumaier), divided by the count.
- Where the compensated sum is not finite it keeps the plain sum: once a square or the running sum is infinite,
  compensation computes ∞ − ∞ and answers NaN, where main's plain sum answered ∞. This keeps #328's error precedence
  and the rescue's trigger (a plain root of 0 or ∞) unchanged.
- `plainSortino` and `scaledDownsideDeviation` both call it; the separate compensated root on the shifted branch is
  gone, as the shared rule already compensates.
- The comments on `plainSharpe` and `plainSortino`, and #328's plan, no longer call main's path verbatim: the excess
  returns are mapped first and SHARPE copies the array. SHARPE's path preserves main's results and error precedence;
  SORTINO's keeps main's checks in main's order with its squares summed compensated.

## Verification

- Reproduced on the branch base: the issue's series gave different ratios in the two orders.
- Pins: `tests/engine/test_sortinoDownsideSum.ts` checks the issue case and generated large-beside-small series in
  both orders against mpmath values from `tests/tools/generate_sortino_downside_sum_reference.py`.
- Property: the mean square is invariant, within the stated relative tolerance, to shuffling, reversing and sorting
  generated returns that span many binary scales (seed printed, `SORTINO_SEED` replays).
- Break-verify: replacing the compensated sum with the plain one fails the pins and the property; dropping the
  non-finite fallback fails the infinity test. The file was restored and checked with `cmp`.
- Differential: main's `risk-metrics-math.ts` and `downside-deviation-math.ts` copied verbatim (import paths only
  rewritten) into a scratch harness and run beside the new code over generated ordinary, mixed-scale, large-beside-
  small and edge inputs (NaN, ±∞, overflowing and underflowing values, odd periods). No error and no non-finite
  answer changed; finite answers moved only on ordinary and large-beside-small series. Against exact Fractions the
  new mean square is always within a unit of the exact value; the old one was further off on most changed inputs.
