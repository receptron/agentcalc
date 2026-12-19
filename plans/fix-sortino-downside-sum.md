# fix: SORTINO's downside deviation loses small squares in its plain sum (#333)

## Problem

SORTINO's downside deviation, √(mean(min(r − t, 0)²)), summed its squared shortfalls with a plain sum on main's path
(`plainSortino`) and on the in-range branch of `scaledDownsideDeviation`. A plain sum drops every square below half
the running sum's last unit, so many small squares beside one large one were lost and, for the issue's example
`[1, -(2 ** -7), ...Array(16381).fill(-(2 ** -34))]`, the ratio differed between that order and its reverse. #328's
rescue path already summed its shifted squares compensated, so the same series answered differently with an
overflowing value in it and without.

## Scope

- Fixed: the mean of SORTINO's squared shortfalls, on every path. Main's path, the rescue's in-range branch and the
  rescue's shifted branch share one rule, `downsideMeanSquare`.
- Widened: a grep of `src/` for downside, semideviation, upside, omega and lower partial moments finds no other
  function in this family; SORTINO is the only downside measure the engine has.
- Left out: other plain sums of squares (`sampleStdev` and its callers, #329; the ANOVA, regression and distance
  helpers) are centred spreads or residuals, a different rule with its own callers and tests. SORTINO's mean is still
  main's `sampleMean`, a plain sum, so the ratio still depends on the order of the returns through the mean
  (`{1E16,1,-1E16}` against `{1E16,-1E16,1}`), and a mean that loses digits to cancellation keeps that error.

## Approach

- `downsideMeanSquare` (new, `downside-mean-square-math.ts`, pure). The shortfalls are shifted by their largest power
  of two, so their squares can neither overflow nor underflow; each square is split exactly (Dekker's `twoProduct`)
  and the parts summed exactly (`exactSum`), giving the sum as a pair; the pair is divided by the count in pairs
  (`ddDivideBy`) and rounded once, then the shift is restored. The mean square is then the nearest double to its exact
  value, so it cannot be farther from exact than main's.
- Main's value is kept where the plain mean square is 0, infinite or NaN, as the rescue trigger (a root of 0 or ∞)
  and the errors key on it: this keeps #328's error precedence. It is also kept where the accurate mean square would
  be subnormal, as restoring the shift there would round a second time.
- Where only a compensation of the plain sum would have overflowed (the plain sum finite, the corrected total not),
  the shifted sum keeps the small squares; the root stays at exponent 0 in `scaledDownsideDeviation`.
- Contract for the ratio: it still rounds through the mean, the root, the quotient and √periods, so it is held to
  `CONTRACT_UNITS` of the engine's own mean over the exact root of the exact mean square, times √periods, and can move
  a few units either way against the fully exact ratio.
- Rounding band: within `BAND_UNITS` of the largest double's last unit around the overflow threshold, finite or
  `#NUM!` follows the rounding of the denominator, as for #319, #328 and #330; main's classification is not
  recomputed to be kept.
- The comments on `plainSharpe` and `plainSortino`, and #328's plan, no longer call main's path verbatim: the excess
  returns are mapped first and SHARPE copies the array.

## Verification

- Reproduced on the branch base: the issue's series gave different ratios in the two orders.
- Pins (`tests/engine/test_sortinoDownsideSum.ts`, values from `tests/tools/generate_sortino_downside_sum_reference.py`):
  the issue case and generated large-beside-small series in both orders; the two near-overflow cases Codex found, as
  labelled engine snapshots with their exact distance from the threshold held to `BAND_UNITS`; the correction-overflow
  series in both orders and its mean square.
- Exact oracle: the mean square equals the BigInt oracle in `tests/engine/exactDyadic.ts` (exact sum of squares,
  divided and rounded once) over every ordered triple of −i/10 and over generated series in the double range; the
  ratio meets the contract over the same inputs, checked exactly by squaring.
- Property: the mean square is invariant to shuffling, reversing and sorting generated returns (seed printed,
  `SORTINO_SEED` replays).
- Break-verify: dropping the pair's low part, the shift, the plain fallback or the subnormal guard, or nudging the
  mean square, each fails at least one of the tests above.
- Differential: main's `risk-metrics-math.ts` and `downside-deviation-math.ts` (import paths only rewritten) beside the
  new code, over the triples and generated ordinary, mixed-scale, large-beside-small and edge inputs. In that sample no
  error and no non-finite answer changed, no mean square moved farther from exact, and the ratios that moved farther
  did so by a few units, inside the contract. Rerun with the harness described in the PR.
