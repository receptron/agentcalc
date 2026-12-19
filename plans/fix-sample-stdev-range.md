# fix: the worksheet spread at both ends of the double range (#329)

## Problem

STDEV.S (and every worksheet spread built like it) squared the deviations at the values' own scale. Near the largest
double the plain sum overflowed, and `overflowSafe` then divided the values by their largest magnitude, which is not a
power of two, so the gap between neighbouring values was rounded before it was squared
(`=STDEV.S(1E308,1.0000000000000002E308)`). Near the smallest double the squares underflowed to 0, so distinct values
had no spread (`=STDEV.S(1E-200,2E-200)`).

The issue's middle row, `=STDEV.S(1,1.0000000000000002)`, is not this bug: the engine reads a number written past 15
significant digits as Excel does, so the second value is 1.

## Scope

Fixed, through `rangeSafeSpread.ts` (pure) and the entry points in `worksheet-spread-math.ts`:

| Call site                                                                                                | Function                                                                          | Side       |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------- |
| statistical.ts `stdevHandler` / `varHandler`                                                             | STDEV, STDEV.S, VAR, VAR.S (aliases), SUBTOTAL and AGGREGATE through the registry | range-safe |
| statistical-analysis.ts                                                                                  | STDEVP, STDEV.P, VARP, VAR.P                                                      | range-safe |
| descriptive.ts                                                                                           | STDEVA, STDEVPA, VARA, VARPA, DEVSQ                                               | range-safe |
| database.ts                                                                                              | DSTDEV, DSTDEVP, DVAR, DVARP                                                      | range-safe |
| risk-metrics-math.ts, scaled-spread-math.ts                                                              | VOLATILITY, SHARPE, VAR.PARAM, CVAR, CAPM.BETA                                    | main       |
| effect-sizes-math.ts                                                                                     | COHEN.D, HEDGES.G                                                                 | main       |
| robust-statistics-math.ts, quantreg-math.ts, table-profile-math.ts, sheets-statistics.ts (MARGINOFERROR) |                                                                                   | main       |
| VARIATION and the other users of `sumOfSquaredDeviations`                                                |                                                                                   | main       |
| scale-tests-math.ts, rlm-math.ts, arima-start-math.ts, naive-bayes-math.ts                               | local copies                                                                      | main       |

`sampleVariance`, `sampleStdev`, `populationVariance`, `populationStdev` and `squaredDeviations` are main's code, bit
for bit; the only change beside them is `sampleSquaredDeviations`, main's sum of squares lifted out of
`sampleVarianceOf` so the worksheet entry points can test it. The callers marked main keep main's answers at the ends
of the range; they are left to a follow-up issue.

Also left out: `overflowSafe` for the mean, median, AVEDEV, SKEW and others, and number literals
(`1.0000000000000002E308` keeps its 17 digits where `1.0000000000000002` is cut to 15).

## Approach

Form main's plain sum of squared deviations first. Keep main's answer from it, bit for bit, wherever that sum is at
most the largest double and at least the count times the smallest normal double. The window is a compatibility choice,
not an accuracy bound: it keeps main's answers where main's sum did not overflow and was not dominated by subnormal
squares, but a square rounded among the subnormals can still move the sum's last digit inside it (±2^-510 with
±1.5·2^-537). Outside that window, with every value finite, work
n·Σu² − (Σu)² exactly in BigInt from the values as whole units of 2^−1074 (`exactRational.ts`), summing Σu and Σu² in
one pass so no per-value BigInt is kept, divide by n times the
divisor, and round once: `nearestOf` for a variance or DEVSQ, `nearestRootOf` for a standard deviation, subnormal and
overflowing answers included. A plain sum of 0 over values that are all the same answers 0 without the exact sum.

The window does not make main's in-range answers exact: near-equal samples at ordinary scale keep main's arithmetic and
its error.

## Verification

- `tests/tools/generate_spread_range_reference.py` writes `tests/engine/fixtures/spread-range-reference.json`: exact
  Fraction sums rounded once, and roots from mpmath settled exactly against the squares of the midpoints. Cases:
  hand-picked rows, the cancelling samples from review (a sparse outlier among many copies, and a tail too small for a
  compensated sum, in both sign orders and both sequence orders, at both ends), seeded samples across the range, pairs
  on and either side of both window edges, and near-equal samples.
- `tests/engine/test_spreadRange.ts`: every fixture row exactly on the exact path and within a unit on the plain one;
  the window's two inclusive ends checked directly; the constant short-circuit and a sample whose plain sum is 0 but
  whose values differ; main's in-window answers bit for bit; every worksheet name, SUBTOTAL and AGGREGATE form and D
  form against rows where main and the exact path differ. Generated samples shifted by powers of two (a pinned seed and
  a clock seed): where a shift takes the plain path, STDEV.S and STDEV.P equal the library's answer bit for bit; where
  both shifts take the exact path, the answers differ by exactly the shift.
- Each part was broken in turn (each window end made exclusive, the exact path replaced by the plain one, the root
  taken from the rounded variance, the constant test made always true, the window removed, each worksheet handler
  wired back to the library alone) and a test failed. Removing the constant shortcut changes only the time taken.
- A differential ran main's engine beside this one over generated ordinary and extreme samples, every target function
  and a set of the callers left on main, and the five library functions directly: nothing changed outside the target
  functions or inside the window.
- A benchmark of STDEV.S and VAR.P against main on a long constant sample and a long ordinary one, and the time and
  peak memory of STDEV.S over a long alternating sample near the largest double, which takes the exact path.
