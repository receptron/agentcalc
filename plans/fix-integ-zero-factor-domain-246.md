# fix: INTEG.TEXT keeps the domain of a body that is 0 where it has a value (#246)

## Problem

A body with a written 0 factor, or a ratio that cancels to 0 in exact arithmetic, integrates to `0`. The text then has
a value where the body is an error: `0*LN(x)` at x ≤ 0, `0/x` and `0/(1/x)` at 0, `0*x^0` at 0.

## Rule

A part with x integrated on its own that is 0 wherever it has a value but may be an error somewhere is its own
antiderivative, written exactly as the body writes it (its derivative is 0 wherever it is defined, and it is an error
exactly where the body is, overflow included):

- read as a ratio that is 0 in exact arithmetic: written as itself unless the part is written as a polynomial (numbers,
  variables, minus, +, −, * and powers by a whole number from 1), which has a value at every x, overflow aside. A
  divisor or a power by 0 can be an error somewhere even where the ratio's own bottom is a constant (`0/(1/x)`);
- not read as a ratio: written as itself where a written 0 is among its factors (through a unary minus and a
  quotient's numerator).

`0*x` and `(x-x)*x` still integrate to `0`. A 0 that is computed, not written (`(1-1)*LN(x)`), goes through the rules
as before. A product whose factors with x are such a part together is one too, written as the body groups it
(`y*(x-x)*(1/x)`), however the rules read the product (with its minuses taken out or not, over a divisor free of x).
Anywhere else, a ratio that is 0 but not written as a polynomial is declined when it would be integrated as a ratio,
rather than integrated as 0; a computed 0 read as a coefficient of a rule (`(x-x)*x^0*EXP(x)`) is outside this rule. Such a part
with more than the product limit of written factors, counted through its minuses and
quotients, is `#N/A`.

## Limits

A zero term inside a sum integrated as one ratio (`0/x + x`) loses its pole as removable singularities do (`x/x`):
that is #405. Exact zero is exact arithmetic; where the engine rounds a part to a nonzero value
(`((x+100000000000000)-100000000000000-x)/x`), the body and the text written as itself still agree.

## Verification

- `hasZeroFactor`, `isWrittenPolynomial` and `isZeroWhereDefined` both directions in
  `tests/engine/test_symbolicProductFactors.ts`.
- INTEG.TEXT: each zero body's text has a value exactly where the body does, at points including the poles.
- Old-vs-new over generated bodies: every changed answer keeps a zero part as the body writes it, inside a larger
  answer too, or is `#N/A`.
