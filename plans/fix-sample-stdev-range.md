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
  in risk-metrics-math.ts (VOLATILITY, SHARPE, VAR.PARAM, CVAR, CAPM.BETA), scaled-spread-math.ts, sheets-statistics.ts,
  table-profile-math.ts, robust-statistics-math.ts and effect-sizes-math.ts.
- `populationVariance` and `populationStdev` (analysis-math.ts): STDEV.P, VAR.P, DSTDEVP, DVARP and their callers.
- `squaredDeviations` (descriptive-math.ts): DEVSQ.
- STDEVA and STDEVPA (descriptive.ts) took the square root of the variance, which underflows first; they now use the
  deviation functions themselves.

Left out:

- `sumOfSquaredDeviations` itself, used by CORREL, SLOPE, RSQ, VIF and the regression metrics: those take ratios of
  such sums, where the scale cancels and their own pair scaling already applies.
- Local variance copies inside model fits (scale-tests-math.ts, rlm-math.ts, arima-start-math.ts,
  naive-bayes-math.ts): internal steps of other statistics, not the spread functions.
- `overflowSafe` for the mean, median, AVEDEV, SKEW and others: it still divides by the largest magnitude rather than a
  power of two. That is a different rule with its own callers.
- Number literals: `1.0000000000000002E308` keeps its 17 digits where `1.0000000000000002` is cut to 15.

## Approach

Shift the values by the power of two that brings the largest magnitude into [1, 2) (`scaleExponent`), which is exact
but for digits below the smallest double. At that scale neither the mean nor a squared deviation overflows or
underflows, and neighbouring values keep their gap. Take the mean, the deviations and the corrected sum of squares
exactly as before, then undo the shift once: on the variance, or on the square root for the deviation, so a deviation
whose square would leave the range is still reached. Where nothing over- or underflows, a power-of-two shift commutes
with every rounding, so those answers are unchanged.

## Verification

- `tests/tools/generate_spread_range_reference.py` writes `tests/engine/fixtures/spread-range-reference.json`: exact
  Fraction sums and mpmath roots, rounded once, over hand-picked and seeded cases at both ends, near-equal values,
  mixed signs, small and larger n, means that overflow, subnormals and subnormal squares.
- `tests/engine/test_spreadRange.ts` pins the issue's calls, STDEVA/STDEVPA and every fixture case within a unit, and
  checks that shifting a sample by a power of two shifts STDEV.S and STDEV.P by the same power.
- Each part of the fix was reverted in turn and a test failed.
- test_normalShortfall.ts pins the engine's own fit near the largest double. The spread of `{0,1.3E308}` moved by a
  unit, still within a unit of mpmath, so its once-rounded VAR.PARAM literal was requoted from the test's own exact
  oracle, and the CVAR edge row whose once-rounded sum is the largest double was re-chosen so it again sits on that edge.
- A differential copied main's functions beside the new ones over generated ordinary and extreme inputs, and a
  whole-formula one ran both engines over STDEV/VAR/DEVSQ, the A family, VAR.PARAM, CVAR, SHARPE and VOLATILITY.
