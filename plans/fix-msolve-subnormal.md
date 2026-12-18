# fix: MSOLVE's diagonal-system test bounds a subnormal entry by the subnormal grid (#105)

## Observed

`MSOLVE_EXACT_SEED=371942` fails "answers each entry of a diagonal system within one rounding, however far apart
B's entries are" in `tests/engine/test_msolveExact.ts`, at entry 0,0: b₀₀ / a₀₀ = 2.1538e-271 / 6.8373e45, a
subnormal quotient.

## Cause: the test's bound, not the solver

Measured against the exact quotient (fractions of the doubles): MSOLVE's answer is one step of the subnormal grid
from the correctly rounded quotient (which is what plain `b / a` gives). Row equilibration scales row 0 by a power
of two that takes b₀₀ below the normal range, so it is rounded once before the quotient is, and the column's other
entry, near the top of the range, leaves no shift that keeps both normal.

A sweep of the test's own diagonal generator over many seeds compared every entry with the correctly rounded
quotient: entries in the normal range always equal it, and subnormal entries are never more than one grid step
from it. So MSOLVE answers within one rounding plus one smallest number, which is what the test's comment claims.

The test's bound did not say that below the normal range: it allowed a relative half unit plus one smallest number.
A relative half unit of a subnormal is far below the fixed grid step there, so the bound did not cover the
correctly rounded quotient's own rounding plus the extra step.

## Fix (test only)

- One rounding is a relative half unit plus half the smallest number (the fixed grid's half step), plus the one
  smallest number the comment already allowed. Normal entries are held as tightly as before.
- The seed's system is pinned as its own case.

Not done: carrying the row-scaled B exactly through the solves (mantissa and exponent) so a subnormal entry is
rounded once. That would be a solver change with its own design; nothing here needs it. The pivot rule is not
touched (#93).

## Verified

- The pinned case and the generated property fail with the previous bound and pass with the new one.
- Shifting MSOLVE's subnormal answers by two grid steps, or its normal answers by one unit, fails the tests.
