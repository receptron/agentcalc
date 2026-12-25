# fix: TAYLOR of a power whose Miller recurrence cancels (#651)

## Problem

`powerFromNonzero` works a^r by Miller's recurrence, p_k = Σ_j ((r + 1)·j − k)·a_j·p_(k−j) / (k·a₀). Its weights
carry both signs, so a step can sum terms far larger than their result. From a start tiny beside the later
coefficients, the terms of x⁴ in (5·2^−293 + 7·2^111·x + 5·2^−51·x²)^2 are about 2^151 times their sum, and the
plain answer is 0 where the true one is 25·2^−102. The plain route is not lost (nothing underflows), so the exact
route, taken only for a lost series, was never tried.

## Fix

- `stepsCancel(a, p, r)`: true where some step's term size Σ|w·a_j·p_(k−j)| times k·EPS·CANCELLATION_ROUNDINGS exceeds
  2^−40 times its sum. That is the plain step's rounding against the limit a coefficient must meet.
- Where the plain route is not lost, its start is normal or exactly formed, and every input is finite, a cancelling
  recurrence also takes `exactPowerSeries`. `keptOrExact` then keeps each plain coefficient within 2^−40 of the exact
  one and replaces the others, so a coefficient the plain route already got right keeps its value bit for bit.
- A start whose power is subnormal but not 0 is not covered: neither route is exact there. Filed as #740.

## Tests

- `tests/tools/generate_taylor_power_cancellation_reference.py` (mpmath, 1500 digits): the issue's formula and drawn
  powers (whole and fractional) of 15-digit polynomials whose start is tiny beside the rest, written to
  `tests/engine/fixtures/taylor-power-cancellation-reference.json`.
- `tests/engine/test_taylorPowerCancellation.ts`: the fixture; the issue's x⁴; a cancellation just past the limit
  (a₁ = 30) and one within it (a₁ = 10); a plain series kept where the exact one differs in its last digits; and
  generated whole powers of positive dyadic polynomials against their exact BigInt expansion.
