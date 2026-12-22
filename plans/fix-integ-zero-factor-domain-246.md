# fix: INTEG.TEXT keeps the domain of a body that is 0 where it has a value (#246)

## Problem

A body with a written 0 factor, or a ratio that cancels to 0 over a divisor with x, integrates to `0`. The text then
has a value where the body is an error: `0*LN(x)` at x ≤ 0, `0/x` at 0.

## Rule

A part with x that is 0 wherever it has a value but not everywhere is its own antiderivative (its derivative is 0
wherever it is defined, and it is an error exactly where the body is):

- read as a ratio: 0 over a divisor with x;
- not read: a written 0 among its factors (through a unary minus and a quotient's numerator).

A ratio 0 over a constant (`0*x`, `(x-x)*x`) is 0 everywhere and still integrates to `0`. A 0 that is computed, not
written (`(1-1)*LN(x)`), goes through the rules as before.

## Limits

Removable singularities that are not 0 (`x/x`) are out of scope.

## Verification

- `hasZeroFactor` and `isZeroWhereDefined` both directions in `tests/engine/test_symbolicProductFactors.ts`.
- INTEG.TEXT: each zero body's text has a value exactly where the body does, at points including the poles.
- Old-vs-new over generated bodies: every changed text is a zero body written as itself.
