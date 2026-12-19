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

Where no step of the plain recurrence leaves the number range, its answer is returned unchanged, bit for bit.

Where a step does, a scaled route is tried:

- Coefficients up to the first overflow are the plain recurrence's; every one after is formed in scaled arithmetic.
- The weight r·j + (j − k) is rounded once from exact pieces, never formed as (r+1)·j − k, which overflows for a
  large r.
- Each term weight · a_j · p_{k−j} is formed from exact products of factors held as a mantissa and a power of two
  (`scaledNumber.ts`, `productPieces`). The sum is rounded once (`scaledSum`) and divided once by k·a_0. a^1 copies a.
- Every coefficient carries a bound on its absolute error. It counts each weight's error (for a plain weight, its
  distance from r·j + (j − k), which covers (r+1)·j − k cancelling for a tiny r), each earlier coefficient's error
  (an uncertain zero included), and the roundings.

The route answers only when:

- the start's power is a normal number;
- every series term is finite;
- every plain step before the overflow kept its relative rounding: each product and quotient of nonzero factors is
  a normal number, never a value lost to underflow or kept with few digits;
- every coefficient's bound, the plain ones before the overflow included, is exactly 0 or below
  `SCALED_ERROR_LIMIT` times a nonzero coefficient;
- every coefficient it answers is exactly 0 or a finite normal number, so none is rounded a second time below them.

Otherwise the plain recurrence's whole answer stands, as on `main`. So the answer is either `main`'s, or a series
whose every scaled coefficient is vouched for. Cases where the route declines:

- an underflowed start or coefficient (#167);
- an infinite term (#169);
- cancellation that consumes the earlier coefficients' digits;
- a tiny exponent's plain weight (#170).

## Verification

- Old and new code side by side over generated series (ordinary starts, tiny starts, starts near the largest double;
  random exponents and lengths), several seeds. No direct coefficient of a power that the old code answered finite
  and nonzero moved. Every change is where the old code answered ∞, NaN or an overflow's 0.
- The moved coefficients against the same recurrence run in mpmath at 80 digits: every one is within rounding of the
  size of its terms.
- A formula built from a power moves where the repaired power feeds it, as ACOSH and ASINH do through a reciprocal
  root. Those moves are corrections.
- `tests/engine/test_taylorPowerOverflow.ts` checks:
  - (A + B·x)^r for A near the largest double, against its closed form;
  - single coefficients against mpmath (a mixed-scale square root, a sum that overflows before k divides it, a large
    and a small exponent);
  - that the plain answer stands for an underflowed start and an infinite term;
  - an exact zero and the identity power on the scaled route;
  - the issue's formulas;
  - the plain rounding at an ordinary start.

  - the plain answer where the route cannot bound a coefficient (cancellation, an uncertain zero, a weight rounded to
    0), including a finite spill (ACOSH of a quadratic) kept rather than turned into #NUM!.

  It fails on the old code, on each earlier version of this PR, and on versions without the fallback to the plain
  answer, without the error limit, ignoring an uncertain zero, or ignoring a weight's error.
