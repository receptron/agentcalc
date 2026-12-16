# A power with a tiny exponent keeps it in the recurrence's weight (#170)

## Problem

`powerFromNonzero` (`taylor-series-math.ts`) weights each term of p_k by `(r + 1)·j − k`. For a tiny r, `r + 1` rounds
to 1, or to 1 plus one ulp, so the weight loses r: `powerSeries([1, 1], 1.2e-16)` answered a slope of
`2.220446049250313e-16` where the true one is `1.2e-16`, and `TAYLOR` of `(1+x)^1.2E-16` with it.

## Fix

Every place the plain route forms the weight in doubles (`plainSum`, `lostBitsBelowNormal`,
`plainStepKeepsPrecision`, `plainWeight`) goes through one `roundedWeight`, `r·j + (j − k)`: the product is rounded
once and `j − k` is an exact small integer, so r survives the sum. The scaled route already formed it that way
(`powerWeight`). `plainWeight`'s bound measures the distance of whatever double it is given from the exact weight, so
it holds for the new form unchanged.

## Scope

Only the weight. A later coefficient below the normal numbers still sends the whole series back to the plain route,
which can lose an earlier coefficient the scaled route had; that is on main for ordinary exponents too, and is #240.

## Tests

- `tests/engine/test_taylorTinyExponent.ts`: the issue's two series, `TAYLOR` of `(1+x)^1.2E-16`, and a generated
  property against the closed form of `(A + B·x)^r` for tiny exponents of both signs, over inputs whose coefficients
  are all normal numbers (#240 excluded). Rerun with `TAYLOR_TINY_SEED=<seed>`. On main all three fail.
- Two pins in `tests/engine/test_taylorPowerOverflow.ts` held main's answers that came from the lost weight:
  `(1E308+1E308*x+1E308*x^2)^1E-17` answered `0` past its first coefficient, and `(1E100+1E167*x+1E210*x^3)^(1+2^-52)`
  answered `#NUM!` because `(r + 1)·1 − 2` rounded to 0. Both now answer mpmath's values, and move to the new test.
- A differential against main over generated series and exponents (tiny, ordinary, integer, large), each answer
  measured against mpmath at high precision: where the two differ the new answer is nearly always closer; where it is
  farther it is by a few rounding units, or the true coefficient lies below the smallest subnormal, where neither
  answer holds a digit of it.
