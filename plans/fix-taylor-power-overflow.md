# fix: TAYLOR's power recurrence overflows for a start near the largest double (#145)

## Problem

`powerFromNonzero` in `src/engine/functions/taylor-series-math.ts` builds each coefficient of a^r as
Σ ((r+1)j − k) a_j p_{k−j} / (k a_0). Several steps of that can leave the number range while the coefficient does not:

- k·a_0 for a start near the largest double, so the coefficient came back 0
  (`=TAYLOR(LAMBDA(x, ACOSH(1E154+1E153*x)), 0, 3)`);
- the products a_j·p_{k−j}, so the answer was `#NUM!` (`=TAYLOR(LAMBDA(x, SQRT(1E308+1E307*x)), 0, 3)`);
- the start's power a_0^r itself, which can underflow to 0 or to a subnormal with few digits, so the later
  coefficients came back wrong or `#NUM!`.

## Scope

- This PR targets the constant power. Other recurrences overflow in the same way (division, LN, EXP, the Cauchy
  product, the rules in `taylor-rules.ts`): #169.
- The mirror of this PR, where a sum underflows partway through the recurrence with a tiny start, is #167.

## Fix

The plain formula is kept wherever every step stays in range, so those coefficients keep their rounding bit for bit.
A coefficient takes the scaled route when:

- its sum or k·a_0 overflows;
- an earlier coefficient already took the scaled route;
- the start's power is below the normal numbers.

On that route each term is formed as ((r+1)j − k)/k · (a_j/a_0) · p_{k−j}, with every factor held as a mantissa and
a power of two (`scaledNumber.ts`), and the products are summed exactly and rounded once (`productPieces`,
`scaledSum`). The start's power is formed from the mantissa and exponent of a_0, with e·r split so its fraction is
not lost.

## Verification

- Old and new code side by side over generated series (ordinary starts, tiny starts, starts near the largest double;
  random exponents and lengths), three seeds. A coefficient the old code answered finite and nonzero moved only where
  the start's power was subnormal. Every other change is where the old code answered ∞, NaN or an overflow's 0.
- The moved coefficients against the same recurrence run in mpmath at 80 digits: every one is within rounding of the
  size of its terms.
- A formula built from a power moves where the repaired power feeds it, as ACOSH and ASINH do through a reciprocal
  root. Those moves are corrections.
- `tests/engine/test_taylorPowerOverflow.ts` checks:
  - (A + B·x)^r for A near the largest double, against its closed form;
  - single coefficients against mpmath (a mixed-scale square root, an underflowed start, a sum that overflows
    before k divides it);
  - the issue's formulas;
  - the plain rounding at an ordinary start.

  It fails on the old code, on the first version of this PR, and on a version that always scales.
