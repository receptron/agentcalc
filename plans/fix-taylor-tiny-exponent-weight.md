# A power with a tiny exponent keeps it in the recurrence's weight (#170)

## Problem

`powerFromNonzero` (`taylor-series-math.ts`) weights each term of p_k by `(r + 1)·j − k`. For a tiny r, `r + 1` keeps
none of r's digits (`1 + 1.2e-16` is `1.0000000000000002`), so the weight loses r: `powerSeries([1, 1], 1.2e-16)`
answered a slope of `2.220446049250313e-16` where the true one is `1.2e-16`, and `TAYLOR` of `(1+x)^1.2E-16` with it.

## Fix

Every place the plain route forms the weight in doubles (`plainSum`, `lostBitsBelowNormal`,
`plainStepKeepsPrecision`, `plainWeight`) goes through one `roundedWeight`:

- where `r + 1` is exact (`r + 1 − 1 === r`: an integer, a half, most ordinary exponents), it is `(r + 1)·j − k` as
  before, so those answers are unchanged. That form's roundings all pass through `(r + 1)·j`, and a sum that cancels in
  the represented inputs cancels in it too; `r·j + (j − k)` in doubles does not keep that (Codex round 1:
  `(1 + 2^50·x³ + 0.63·2^100·x⁶)^-0.26` has an exact 0 at x⁶, which main answers and the other form does not);
- where `r + 1` drops bits of r, that form computes another exponent's power, and `r·j + (j − k)` keeps r. The
  scaled route already formed it that way (`powerWeight`).

`plainWeight`'s bound measures the distance of whatever double it is given from the exact weight, so it holds for
either form.

## Scope

Only the weight. A later coefficient below the normal numbers still sends the whole series back to the plain route,
which can lose an earlier coefficient the scaled route had; that is on main for ordinary exponents too, and is #240.

## Tests

- `tests/engine/test_taylorTinyExponent.ts`: the issue's two series, `TAYLOR` of `(1+x)^1.2E-16`, two cases against
  mpmath (below), and a generated property against the closed form of `(A + B·x)^r` for tiny exponents of both signs,
  over inputs whose coefficients are all normal numbers (#240 excluded). Rerun with `TAYLOR_TINY_SEED=<seed>`. On main
  its cases fail.
- Codex's cancelling cases are pinned to their exact values.
- Two pins in `tests/engine/test_taylorPowerOverflow.ts` held main's answers that came from the lost weight:
  `(1E308+1E308*x+1E308*x^2)^1E-17` answered `0` past its first coefficient, and `(1E100+1E167*x+1E210*x^3)^(1+2^-52)`
  answered `#NUM!` because `(r + 1)·1 − 2` rounded to 0. Both now answer mpmath's values, and move to the new test.
- Differentials against main, each answer measured against the truth:
  - generated series and exponents (tiny, ordinary, integer, large) against mpmath: where the answers differ, the new
    one is nearly always closer, and where it is farther it is by a few rounding units, or the true coefficient lies
    below the smallest subnormal, where neither answer holds a digit of it;
  - generated cancelling series `(1 + B·x^j + C·x^(2j))^r` with C at or near the cancelling value, against exact
    fractions: where `r + 1` is exact the answers are identical to main's; elsewhere the new one is closer more often
    and never farther by more than a few rounding units of the cancelling terms.
