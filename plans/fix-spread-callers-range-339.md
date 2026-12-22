# fix: the spreads' callers keep their range at both ends of the double range (#339)

## Problem

#329 made the worksheet spreads (STDEV, VAR, DEVSQ) range-safe. Other functions still squared their values at their
own scale, so a spread underflowed to 0 or overflowed where the exact answer is finite: SHARPE, VOLATILITY,
VAR.PARAM, CVAR, CAPM.BETA, COHEN.D, HEDGES.G, VARIATION, SEM, MARGINOFERROR, QUANTREG's bandwidth and the table
profile's standard deviation.

## Rule

A sample whose values all lie in the plain scale (0, or a magnitude in [2^-400, 2^400]) keeps main's arithmetic
unchanged. A sample of finite values with any value outside it is worked exactly:

- `exact-sample-statistics-math.ts` reads every value as an integer count of 2^-1074, takes the exact sums Σx and
  Σx², and forms each statistic as one rational, rounded once to a double (square roots through `nearestRootOf`).
  SHARPE, VOLATILITY, SEM, VARIATION, CAPM.BETA, COHEN.D and HEDGES.G answer that rounding; past the largest
  double they answer `#NUM!`, and where the exact spread is 0 their usual `#DIV/0!`.
- VAR.PARAM, CVAR and MARGINOFERROR take the exact sample spread as a mantissa and a power of two, so the normal or
  t factor multiplies it before the power is restored. VAR.PARAM and CVAR keep main's shifted spread where a value
  is past the top of the plain scale, whose rounding there is already pinned.
- A spread on its own (the table profile) uses the worksheet spread from #329.
- QUANTREG's bandwidth takes σ of y and the residuals' quartile spread each at its own power of two (y by its
  largest value, the residuals by the neighbours their quartiles interpolate between), compares them exactly, and
  restores the smaller's power last.
- SHARPE takes the exact path where the returns as written are outside the band, so an in-band sample keeps main's
  answer whatever its excess over the level. Its exact work is over the excess returns as doubles, each already
  rounded, so a level lost in a subtraction stays lost.

## Tests

- `tests/tools/generate_spread_callers_range_reference.py` writes exact references (Fractions, roots settled to the
  nearest double; VAR.PARAM and CVAR's normal factor from mpmath) for hand-picked, generated and review-found
  samples at both ends of the range, including every order of a cancelling sample.
- `tests/engine/test_spreadCallersRange.ts` checks each function against them: the exact-path functions equal the
  reference, and `#NUM!` where it is past the largest double; VAR.PARAM and CVAR within a few units of their terms.
  It pins the issue's cases, MARGINOFERROR, DESCRIBE's std, QUANTREG's bandwidth and the helpers in both directions.

## Verification

Old and new compared over generated samples (`SEED`, `TRIALS` in the scratch harness): every sample in the plain
scale answers the same; changes are only where a value is outside it.

## Out of scope

CORREL, PEARSON, RSQ, SLOPE and STEYX already answer through their own range-safe sums. QUANTREG's covariance,
whose sparsity squared overflows for large y, and the variances inside other model fits (naive Bayes, RLM, the ARIMA
start, the scale tests) are not changed here.
