# Fix: the normal quantile of a subnormal probability (#125)

## Problem

`normalQuantile` refines Acklam's starting point with Halley steps on Φ(z) − p. Below the smallest normal double,
Φ(z) rounds to the few bits a subnormal holds, so the steps cannot correct the start: at p = 5E-324 the answer is
off from the eighth significant digit. Every caller (NORM.S.INV, NORM.INV and the functions that take a normal
quantile) inherits it.

## Fix

For 0 < p below the smallest normal double, `normalQuantile` answers `normalQuantileOfLog(log p)`, which solves
log Φ(z) = log p by Newton's method on the log CDF (scipy's `ndtri_exp`). log p of a subnormal is exact to the
rounding of `Math.log`, so the digits are kept.

- p ≥ the smallest normal double takes the same path as before; p = 0 stays NaN.
- `log-normal-tail-math.ts` already imports `normalCdf` and `normalQuantile` from `distribution-math.ts`, so the
  two modules now import each other. Both only call the other inside functions, never at load time.

## Verification

- `tests/tools/generate_distribution_reference.py` writes `subnormalNormalQuantile`: p from 5E-324 to 2.2E-308 at
  the double read, bisected on mpmath's ncdf at 50 digits. `test_distributions.ts` holds them to four units in the
  last place; the test fails on `main`.
- Old and new `normalQuantile` were run side by side on generated p across every binade from 2^-1074 to 1: every
  p at or above the smallest normal double gave an identical answer (`Object.is`).
