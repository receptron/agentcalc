# fix: the spreads' callers keep their range at both ends of the double range (#339)

## Problem

#329 made the worksheet spreads (STDEV, VAR, DEVSQ) range-safe. Other functions still squared their values at their
own scale, so a spread underflowed to 0 or overflowed where the exact answer is finite: SHARPE, VOLATILITY,
VAR.PARAM, CVAR, CAPM.BETA, COHEN.D, HEDGES.G, VARIATION, SEM, MARGINOFERROR, QUANTREG's bandwidth and the table
profile's standard deviation.

## Rule

Each caller has its own contract, because a ratio's scale cancels while a spread's does not.

- A spread on its own (SEM, MARGINOFERROR, the table profile, QUANTREG's bandwidth) uses the worksheet spread from
  #329 (`worksheetSampleStdev` / `worksheetPopulationStdev`).
- `scaledSampleStdev` carries a spread whose squares fall among the subnormals as the spread of the values shifted
  to unit scale, with the power of two apart. SHARPE, VOLATILITY, VAR.PARAM and CVAR read it.
- A ratio (VARIATION, COHEN.D, HEDGES.G) is worked on the values shifted to unit scale, by one power for every
  series it compares, where the squares or the plain answer leave the range.
- CAPM.BETA shifts the series and the benchmark by their own powers, takes the products and the squares of the same
  deviations, and restores the difference of the powers once. `CAPM.BETA({0,1E200},{0,1})` stays 1E200.
- In range, every function keeps its plain answer: the shifted path is taken only where the plain one left it.

`unit-scale-math.ts` holds the shift and the test of whether the squares left the range, as pure functions.

## Tests

- `tests/tools/generate_spread_callers_range_reference.py` writes exact references (Fractions, roots settled
  exactly; VAR.PARAM and CVAR's normal factor from mpmath) for hand-picked and generated samples at both ends of
  the range; `tests/engine/test_spreadCallersRange.ts` checks each function against them, plus the issue's cases
  and the helpers in both directions.
- `tests/engine/test_scaledSpread.ts`: a subnormal spread is now carried shifted.

## Verification

Old and new compared over generated samples across the range: in range nothing changed except CAPM.BETA answers
that were `#NUM!` from an overflowing intermediate. The new suite fails on the old tree in every test.

## Out of scope

CORREL, PEARSON, RSQ, SLOPE and STEYX were probed at both ends of the range and already answer through their own
range-safe sums. The variances inside model fits (naive Bayes, RLM, the ARIMA start, the scale tests) are not
changed here.
