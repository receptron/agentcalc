# fix: TAYLOR's power recurrence overflows for a start near the largest double (#145)

## Problem

`powerFromNonzero` in `src/engine/functions/taylor-series-math.ts` builds each coefficient of a^r as
Σ ((r+1)j − k) a_j p_{k−j} / (k a_0). Several steps of that can leave the number range while the coefficient does not:

- k·a_0 for a start near the largest double, so the coefficient came back 0
  (`=TAYLOR(LAMBDA(x, ACOSH(1E154+1E153*x)), 0, 3)`);
- the products a_j·p_{k−j}, so the answer was `#NUM!` (`=TAYLOR(LAMBDA(x, SQRT(1E308+1E307*x)), 0, 3)`);
- the weight (r+1)·j for a large r.

## Scope

- This PR targets the constant power. Other recurrences overflow in the same way (division, LN, EXP, the Cauchy
  product, the rules in `taylor-rules.ts`): #169.
- A start whose power underflows, and a sum that underflows partway through the recurrence: #167.

## Fix

The plain formula is kept wherever every step stays in range, so those coefficients keep their rounding bit for bit.

The rule names what is permitted rather than what is excluded. A coefficient takes the scaled route only when:

- its sum or k·a_0 overflows, or an earlier coefficient already took the route; and
- the start's power is a normal number; and
- every series term and earlier coefficient it reads is finite.

Anywhere else the plain answer stands, `#NUM!` included. That rejects some sound cases on purpose: an underflowed
start (#167) and an infinite term from another rule (#169).

On the scaled route each term is formed as (r·j/k + (j − k)/k) · (a_j/a_0) · p_{k−j}, with every factor held as a
mantissa and a power of two (`scaledNumber.ts`), and the products are summed exactly and rounded once
(`productPieces`, `scaledSum`). The weight is never formed as (r+1)·j, which overflows for a large r and loses a small
one.

## Verification

- Old and new code side by side over generated series (ordinary starts, tiny starts, starts near the largest double;
  random exponents and lengths), several seeds. No coefficient the old code answered finite and nonzero moved. Every
  change is where the old code answered ∞, NaN or an overflow's 0.
- The moved coefficients against the same recurrence run in mpmath at 80 digits: every one is within rounding of the
  size of its terms.
- A formula built from a power moves where the repaired power feeds it, as ACOSH and ASINH do through a reciprocal
  root. Those moves are corrections.
- `tests/engine/test_taylorPowerOverflow.ts` checks:
  - (A + B·x)^r for A near the largest double, against its closed form;
  - single coefficients against mpmath (a mixed-scale square root, a sum that overflows before k divides it, a large
    and a small exponent);
  - that the plain answer stands for an underflowed start and an infinite term;
  - the issue's formulas;
  - the plain rounding at an ordinary start.

  It fails on the old code, on each earlier version of this PR, on a version that always scales, on one without the
  permit check, and on one that forms the weight as (r+1)·j.
