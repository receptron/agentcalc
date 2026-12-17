# fix: TAYLOR's scaled route vouches for each coefficient alone (#240)

## Problem

`vouchedAnswers` in `src/engine/functions/taylor-series-math.ts` returned null for the whole series when any nonzero
scaled coefficient was not a normal number. `powerFromNonzero` then fell back to the plain recurrence for every order,
so one subnormal coefficient took the vouched answers of all the others with it: `powerSeries([1e-100, 1.2347e-320, 0,
0], 0.3)` answered 0 at x, where the same series without the two zero orders answers mpmath's value.

## Change

- `vouchedAnswers` answers each coefficient on its own: the scaled value where it is 0 or a normal number, null where it
  is not.
- `eachVouchedOr` takes, order by order, the scaled answer where there is one and the plain recurrence's where there is
  not. `powerFromNonzero`'s main answer goes through it; the per-order correction after a lost weight already read one
  answer at a time and keeps doing so.
- The checks that refuse the scaled route as a whole (`withinLimit` and the terms' own failure) are unchanged.

## Tests

- `test_taylorTinyExponent.ts`: the generated property against the closed form of `(A + B·x)^r` now checks every normal
  coefficient whatever the others are, rather than skipping a trial with any subnormal coefficient; the closed form is
  formed from its factors with the power of two kept apart, so no partial product underflows where a coefficient
  before it is subnormal (each product still rounds). The property asserts that enough trials mix subnormal and normal coefficients. The issue's two series are
  pinned to mpmath.
- `test_taylorPowerOverflow.ts`: three pins held the all-or-nothing answers. `(1E100+1E-249*x+1E308*x^2)^0.25` and its
  `1E-248` twin, and `1E150*SQRT(1E308+1E-200*x^2+1E307*x^3)`, answered `#NUM!`; they now answer the vouched orders,
  checked against mpmath, with the subnormal or zero order as the plain recurrence gives it. `(1 + 1E155·x + x³)²`
  keeps the plain `Infinity` at x² and answers x³ exactly.

## Verification

- On the old `taylor-series-math.ts` the widened property and the pins fail.
- Mutants: answering a non-normal coefficient, always plain, and all-or-nothing in the main answer: each is red.
- Old and new side by side over generated series with extreme exponents, on a random sample of the coefficients that
  changed: each whose true value is normal is within a few ulps of mpmath's at 6000 bits, and each whose true value is
  below the normal numbers was NaN before and is now its correctly rounded value. The harness was throwaway.
