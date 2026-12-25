# fix: PANELOLS's and DID's correction factor before the exact variance rounds (#666)

## Problem

`PANELOLS` robust/clustered and `DID` clustered multiply the rounded exact covariance by their finite-sample factor
(`scaledCovariance`). A variance at the subnormal floor rounds to 0 first, though the factor would lift it to a double.

## Approach

- `scoreCovariance` takes a `scale` that multiplies its sums factor: in the exact route it enters `weightedGram`'s factor
  (and the exact Wald factor) before the sums round, as `OLS`'s cluster and HAC corrections do; in doubles it multiplies
  the factor as before.
- `baseCovariance` passes it through (`{ divisor, source, scale }`); `PANELOLS` and `DID` pass their factor there, and
  `scaledCovariance` / `scaledWaldCovariance` go.
- A standard error away from the floor can change in its last bit (the factor is applied per score row before the sum
  instead of after the rounding).

## Tests

`tests/engine/test_covarianceExactScores.ts`: the issue's `PANELOLS` case (s, was 0) and a `DID` clustered case at the
floor (√MIN_VALUE, was 0); the scale's effect on both covariances and the exact Wald factor.
