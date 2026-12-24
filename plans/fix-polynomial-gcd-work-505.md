# Polynomial gcd worked over the integers (#505)

## Problem

`APART`, `POLYGCD` and `POLYFACTOR` of a dense polynomial of degree 60 took seconds. The time is
in `polyGcd` and `polyExtendedGcd` (`rational-polynomial-math.ts`): Euclid's algorithm over the rationals makes every
remainder monic, so each coefficient becomes a fraction whose numerator and denominator grow with every step, and
reducing those fractions (a big-integer gcd per coefficient per step) dominates the work.

## Change

- The integer route takes inputs of at most 61 coefficients (`INTEGER_ROUTE_MOST_TERMS`): the degree APART and
  POLYFACTOR accept, and the issue's case. Longer inputs keep Euclid's algorithm over the rationals, as on main, since
  long sparse inputs keep cheap quotients there that the integer route's scaling and common denominator lose.

- `integer-remainder-sequence-math.ts` (new, pure): pseudo-division, scaling each coefficient by lc(b) only when a
  step reads or changes it (so a long dividend over a divisor with leading coefficient ±1 costs steps times the
  divisor's length, not the dividend's); a reduced remainder for the gcd, which scales only where lc(b) does not divide
  the coefficient taken out; the gcd as the higher-degree input reduced by the other, then the last member of the
  subresultant sequence without its content (the primitive remainder sequence where a division is not exact); and the
  same sequence with its cofactors for the extended gcd. Either sequence stops at a constant member. The subresultant
  sequence's exact divisions bound the coefficients without a content gcd at every step, which dominates for long
  coefficients. No fraction is formed; every division the subresultant theory makes exact is checked, and the sequence
  declines (null) where one is not.
- `polyGcd`: the inputs as whole numbers over a common denominator, their primitive gcd made monic.
- `polyExtendedGcd`: the subresultant sequence of the inputs as whole numbers (the higher degree first), its last
  member and cofactors scaled back by the inputs' scales and the member's leading coefficient; Euclid's algorithm over
  the rationals where that sequence declines, or where one input is zero.

## Why the answers are the same

Each member of either integer sequence is a nonzero rational multiple of the remainder Euclid's algorithm forms at the
same step, so the last nonzero member is a multiple of the gcd and its cofactors the same multiple of Euclid's.
Made monic, the gcd is the same; the cofactors of least degree with s·a + t·b = gcd are unique, except where
the two inputs have the same degree as their gcd (one a multiple of the other), where both routes take the second
input as the gcd: s = 0 and t = 1/lc(b).

## Verification

- Old `polyGcd` and `polyExtendedGcd` copied beside the new ones over generated pairs with shared factors, fractional
  coefficients, zeros and both degree orders: identical gcds and cofactors.
- `tests/engine/test_integerRemainderSequence.ts`: the gcd divides both inputs and leaves coprime cofactors; the
  extended gcd satisfies s·a + t·b = gcd with cofactors of least degree; zero inputs; the issue's dense cell.
- The issue's four cells timed before and after (the scratchpad harness `p505/cells.ts`).

## Left out

`polyDivide` and the rest of `partial-fraction-math.ts` still work over the rationals; with the gcds fast they are no
longer where the time goes for the issue's cells.
