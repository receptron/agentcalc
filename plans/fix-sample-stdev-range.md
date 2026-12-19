# fix: the sample spread at both ends of the double range (#329)

## Problem

`sampleStdev` (and every spread built like it) squared the deviations at the values' own scale. Near the largest
double the plain sum overflowed, and `overflowSafe` then divided the values by their largest magnitude, which is not a
power of two, so the gap between neighbouring values was rounded before it was squared
(`=STDEV.S(1E308,1.0000000000000002E308)`). Near the smallest double the squares underflowed to 0, so distinct values
had no spread (`=STDEV.S(1E-200,2E-200)`).

The issue's middle row, `=STDEV.S(1,1.0000000000000002)`, is not this bug: the engine reads a number written past 15
significant digits as Excel does, so the second value is 1. `sampleStdev([1, 1 + 2^-52])` was already right.

## Scope

Fixed, all through one pure rule in `src/engine/functions/scaledSpread.ts`:

- `sampleVariance` and `sampleStdev` (statistical-math.ts): STDEV, STDEV.S, VAR, VAR.S, DSTDEV, DVAR, and the callers
  in risk-metrics-math.ts (VOLATILITY, SHARPE, VAR.PARAM, CVAR), scaled-spread-math.ts, sheets-statistics.ts,
  table-profile-math.ts, robust-statistics-math.ts and effect-sizes-math.ts.
- `populationVariance` and `populationStdev` (analysis-math.ts): STDEV.P, VAR.P, DSTDEVP, DVARP and their callers.
- `squaredDeviations` (descriptive-math.ts): DEVSQ.
- STDEVA and STDEVPA (descriptive.ts) took the square root of the variance, which underflows first; they now use the
  deviation functions themselves.
- CAPM.BETA (`marketBeta`): its benchmark variance and its covariance are taken over both series shifted by one power
  of two, where either series' plain squares leave the range, so the ratio keeps the digits the two share.
- SHARPE, VOLATILITY, VAR.PARAM and CVAR (`riskSampleStdev`): a spread below the smallest normal double is not carried
  into their products and quotients. There they answer as main did, the spread taken by the plain arithmetic, which in
  practice is main's zero-spread answer. A normal spread, however small, goes through. An exponent-carrying spread
  through these fits was not built.

Left out:

- `sumOfSquaredDeviations` itself, used by CORREL, SLOPE, RSQ, VIF and the regression metrics: those take ratios of
  such sums, where the scale cancels and their own pair scaling already applies.
- Local variance copies inside model fits (scale-tests-math.ts, rlm-math.ts, arima-start-math.ts,
  naive-bayes-math.ts): internal steps of other statistics, not the spread functions.
- `overflowSafe` for the mean, median, AVEDEV, SKEW and others: it still divides by the largest magnitude rather than a
  power of two. That is a different rule with its own callers.
- Number literals: `1.0000000000000002E308` keeps its 17 digits where `1.0000000000000002` is cut to 15.

## Approach

Take main's plain arithmetic first: the plain mean, its deviations and their corrected sum of squares. Keep it, bit for
bit, wherever that sum is finite and at least the count times the smallest normal double: a square rounded among the
subnormal numbers then cannot reach the sum's last digit. Only outside that window shift the values by the power of two
that brings the largest magnitude into [1, 2) (`scaleExponent`), exact but for digits below the smallest double, take
their mean with a compensated sum (a plain mean of near-equal values drifts by many gaps, which the correction cannot
take back), the deviations and the corrected sum of squares, and undo the shift once: on the variance, or on the square
root for the deviation, so a deviation whose square would leave the range is still reached. The window test costs one
comparison on a sum main already forms, so ordinary data costs what it did on main.

The window does not make main's in-range answers exact: near-equal samples at ordinary scale keep main's arithmetic and
its error. Shifting such a sample out of the window changes its arithmetic, so the shifted and unshifted answers can
differ by a unit or two.

## Verification

- `tests/tools/generate_spread_range_reference.py` writes `tests/engine/fixtures/spread-range-reference.json`: exact
  Fraction sums and mpmath roots, rounded once, over hand-picked and seeded cases at both ends, near-equal values,
  mixed signs, small and larger n, means that overflow, subnormals and subnormal squares.
- The generator also writes near-equal samples at both ends (many copies of one double and a few of its successors),
  pairs either side of both window edges, and the VAR.S and VAR.P rows main misses.
- `tests/engine/test_spreadRange.ts` pins the issue's calls, STDEVA/STDEVPA and every fixture case within a unit; main's
  in-window answers for `=STDEV.S(1E146,2E146,8E146)` and `=STDEV.S(1E-146,2E-146,1.5E-145)` bit for bit; CAPM.BETA
  of a tiny series against itself, of returns whose squares alone underflow, and of a constant benchmark; the risk
  metrics over a subnormal spread and over a tiny normal one. Shifting a sample by powers of two outside the window
  shifts STDEV.S and STDEV.P exactly, and any shift stays within two units of the unshifted answer.
- `test_sharpeSortinoOverflow.ts` records one contract change: SHARPE of `{1E-200,2E-200}` with periods NaN or
  +Infinity was #DIV/0! (spread 0) and is #NUM!.
- Each part of the fix was reverted in turn and a test failed.
- test_normalShortfall.ts pins the engine's own fit near the largest double. The spread of `{0,1.3E308}` moved by a
  unit, still within a unit of mpmath, so its once-rounded VAR.PARAM literal was requoted from the test's own exact
  oracle, and the CVAR edge row whose once-rounded sum is the largest double was re-chosen so it again sits on that edge.
- A differential copied main's functions beside the new ones (DEVSQ, VAR, STDEV, VOLATILITY, SHARPE, VAR.PARAM, CVAR,
  CAPM.BETA) over generated ordinary inputs, required to change nothing, and over extreme ones, whose STDEV answers were
  checked against mpmath. CAPM.BETA was checked to be unchanged by a power-of-two scale across the range.
- A benchmark of STDEV.S over a long ordinary series against main.
