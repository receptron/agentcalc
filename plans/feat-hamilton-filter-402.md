# feat: HAMILTON.FILTER (#402, third bullet)

## Goal

Hamilton's (2018) regression trend-cycle decomposition, as statsmodels 0.15's `tsa.filters.hamilton_filter`.

## Design

- `hamilton-filter-math.ts`: the design matrix of a constant and the p values from h back, solved once by the engine's `leastSquaresSolution`; fitted values are the trend, residuals the cycle.
- `hamilton-filter.ts`: wrapper; values through `seriesArg`; h and p whole numbers ≥ 1 with statsmodels' defaults 8 and 4; at least 2p + h values, else `#NUM!`; spills a header and trend, cycle rows, `#N/A` where statsmodels has NaN.

## Verification

- `tests/tools/generate_hamilton_filter_reference.py`: statsmodels 0.15.0 over seeded random walks with Hamilton's recommended (h, p) and others → `test_hamiltonFilterReference.ts`.
- `test_hamiltonFilter.ts`: a line is all trend, the defaults, refusals.

This PR covers only the HAMILTON.FILTER bullet of #402.
