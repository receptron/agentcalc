# fix: the TAYLOR range-kept suite's reference loses terms to underflow (#376)

## Finding

`TAYLOR_RANGE_SEED=997973` fails `tests/engine/test_taylorRangeKept.ts` at a quotient's x⁵. Worked in exact
fractions (Python `fractions`), the quotient is what the engine answers, to the last digit or so. The suite's
reference is wrong: it scales the inputs down by powers of two to keep the plain recurrence's products in range, and
that pushes b₁·q₀ below the smallest double, so it loses q₁ and every later coefficient that reads it.

## Fix (test side only)

- The reference is each recurrence worked in exact rationals (`tests/engine/exactRational.ts`, which shares no code
  with the engine), rounded once to a double (the discarded remainder kept as a sticky bit, so no false tie). EXP's is
  e^{a₀}, approximated in doubles, times the exact exp(a − a₀).
- With an exact reference the tolerance tightens from 2^-30 to 2^-39: the engine vouches for 2^-40 of each recovered
  coefficient, and the reference adds its final rounding, and for EXP the error of e^{a₀}.
- The seed's quotient is pinned as a fixed case.

## Verification

- The failing seed passes; a sweep of seeds from two bases (run the property over many seeds with a scratch copy of the
  suite) found no failure, and every seed recovered more than the required share.
- No engine code changes.
