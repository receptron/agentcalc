# fix: incomplete beta at the bottom of the doubles (#141)

## Problem

`regularizedBetaFromLogs` answers 0 where I_x(a, b) is a representable subnormal. The continued fraction's front
x^a (1−x)^b / B(a, b) was declared vanished once it fell below the smallest double, before the division by a, which
for a below 1 lifts the answer back up. `=CORREL.TEST({1;-1;0},{1;-1;1E-323})` answered 0 for an exact p that
rounds to the smallest double.

Measuring the fix against mpmath showed a second loss on the same path: a front formed as a subnormal is rounded to
the subnormals' coarse grid before the division, and a shape below 1 magnifies that rounding, so subnormal answers
were off by whole units of the smallest double (several units for small a).

## Fix

`src/engine/functions/beta-lower-front-math.ts`, used by the lower side of `regularizedBetaFromLogs`:

- `lowerFrontLift(a)`: −ln a for a below 1, else 0. The vanishing test adds it on the lower side, so a front is 0
  only when the answer itself would be.
- `LOG_HALF_SMALLEST`: the vanishing threshold is now half the smallest double, below which e^y rounds to 0 rather
  than up to the smallest.
- `lowerTailFromFront(logFront, fraction, a)`: a front below the normal doubles is formed 2^k larger, divided, and
  scaled back by an exact power of 2, so the answer is rounded once. k·ln 2 is added in fdlibm's split form so the
  logarithm's own bits are not rounded away.

Fronts in the normal range take the same arithmetic as before, bit for bit.

## Scope

- Only the lower side changes. On the upper side the answer is 1 − (something below the doubles), which is 1 either
  way.
- The issue's first example, I at x = 1.25e-647 with a = b = ½, is below half the smallest double by mpmath, so 0 is
  its correctly rounded answer; the test pins that rather than the issue's estimate.
- For a front so far below the doubles that k reaches its cap (the reciprocal of 2^k must stay normal), the answer
  may still be rounded twice; only a tiny first shape lifts such a front back into the subnormals.

## Tests

`tests/engine/test_betaSubnormal.ts`:

- mpmath fixture (`tests/tools/generate_beta_subnormal_reference.py`, mpmath 1.3.0): answers on either side of each
  rounding boundary (0 or the smallest, 1 or 2 units, far above), for shapes below and above 1.
- The issue's examples, including CORREL.TEST on a sheet; 0 far below the doubles and 1 on the upper side.
- The two helpers, both directions, with NaN, −∞ and a zero fraction.
- Generated shapes (seed printed, `BETA_SUBNORMAL_SEED`): agreement with the series' leading term to half a
  subnormal plus relative rounding, and monotone in x.
