# fix: ln B for two shapes from 10 keeps a few ulps of itself (#898)

## Problem

`test_betaLargeShapeFront`'s generated check compares the deviance front with the direct one,
a·ln x + b·ln(1 − x) − ln B(a, b), within a few ulps of each term. At `BETA_FRONT_SEED=434520` it failed. mpmath at
the case's inputs puts the deviance front within its rounding of the true value; the direct form was off because
`logBeta` was off by far more than a few ulps of ln B.

`logBeta` took ln Γ(p) + p − p·ln(p + q) + … (SLATEC's split) for every q from 10. With p large too, ln Γ(p) and
p·ln(p + q) are each far larger than ln B and cancel, so the answer kept a few ulps of ln Γ(p), not of ln B. The engine,
not the test's allowance, was wrong.

## Change

`special-functions.ts` `logBeta`: with both shapes from 10, ln B is taken by Stirling's form for all three gammas
(`logBetaOfLargeShapes`, formerly used only once the split overflowed): ln √2π + δ(p) + δ(q) − δ(p + q) − ½ ln p
− p·ln(1 + q/p) − (q − ½)·ln(1 + p/q). Its large terms share one sign, so it keeps a few ulps of ln B. A smaller shape
below 10 keeps SLATEC's split, and both below 10 the gamma sum, as before.

## Verification

- `tests/tools/generate_log_beta_large_shapes_reference.py` writes `fixtures/log-beta-large-shapes-reference.json`:
  ln Γ(a) + ln Γ(b) − ln Γ(a + b) at a precision growing with a + b, for the issue's shapes, fixed pairs and seeded
  pairs near and far apart. `test_betaLargeShapeFront.ts` holds `logBeta` to a few ulps of each, both ways round; main
  fails it.
- The pins in `test_betaHugeShapes.ts` that held `logBeta` to main's bits are dropped: two of them were main's
  inaccurate values, and all three are in the new fixture.
- The generated agreement check passes at the issue's seed and over a sweep of seeds.
