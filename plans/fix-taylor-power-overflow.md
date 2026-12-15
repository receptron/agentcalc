# fix: TAYLOR's power recurrence overflows for a start near the largest double (#145)

## Problem

`powerFromNonzero` in `src/engine/functions/taylor-series-math.ts` builds each coefficient of a^r as
Σ ((r+1)j − k) a_j p_{k−j} / (k a_0). For a start a_0 near the largest double, k·a_0 overflows (the coefficient comes
back 0, as in `=TAYLOR(LAMBDA(x, ACOSH(1E154+1E153*x)), 0, 3)`). The products a_j·p_{k−j}, which grow like a_0^(1+r),
can also overflow (`#NUM!`, as in `=TAYLOR(LAMBDA(x, SQRT(1E308+1E307*x)), 0, 3)`), while the coefficient itself is
finite.

## Scope

- Only the power recurrence multiplies a term of a by a term of the result. In division, log and exp the products stay
  within the size of their inputs.
- The mirror at the other end (a tiny start, where the products underflow) is #167. It is left out here, because
  telling an underflowed sum from an exact 0 needs its own design.
- A coefficient whose single terms already pass the largest double before they cancel stays `#NUM!`.

## Fix

The plain formula is kept wherever its sum and k·a_0 are finite, so those coefficients keep their rounding bit for bit.
Only where either overflows is each term divided by a_0 before the sum, and the sum divided by k.

## Verification

- Old and new side by side over generated series (ordinary starts, tiny starts, starts near the largest double; random
  exponents and lengths), three seeds: no coefficient that the old code answered finite and nonzero moved.
- The moved coefficients against the same recurrence run in mpmath at 80 digits: every one is within rounding of the
  size of its terms.
- `tests/engine/test_taylorPowerOverflow.ts` checks (A + B·x)^r for A near the largest double against its closed form,
  plus the two formulas above. It fails on the old code and with either guard removed.
