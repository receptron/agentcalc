# A power with a tiny exponent keeps it in the recurrence's weight (#170)

## Problem

`powerFromNonzero` (`taylor-series-math.ts`) weights each term of p_k by `(r + 1)·j − k`. For a tiny r, `r + 1` keeps
none of r's digits (`1 + 1.2e-16` is `1.0000000000000002`), so the weight loses r: `powerSeries([1, 1], 1.2e-16)`
answered a slope of `2.220446049250313e-16` where the true one is `1.2e-16`, and `TAYLOR` of `(1+x)^1.2E-16` with it.

## Fix

The plain recurrence keeps main's weight `(r + 1)·j − k`, so every answer it gives is main's bit for bit. What changes
is when it answers. Like a product that loses bits below the normal numbers, weights that move a plain step by more than
`SCALED_ERROR_LIMIT` of its sum mean the step has not kept its precision (`weightsKeepPrecision`). The move is
Σ |Δw_j|·|a_j·p_{k−j}|, Δw_j being the distance of the plain weight from the exact `r·j + (j − k)`. The series then
takes the scaled route, which forms every weight exactly (`powerWeight`), takes every step from the first (no plain
coefficient carries the plain weights' error into a scaled one), and answers where it can vouch for every coefficient;
where it cannot, main's plain answer stands.

`weightsKeepPrecision` first bounds each Δw_j by the three roundings of the plain weight, which settles a step at the
cost of a few doubles per term; only a step that bound does not settle is measured against the exact weights. A weight
whose distance or term is 0 moves nothing, however large the other: a weight multiplying 0 (`r = 1/3`, `j = 3`, `k = 4`,
whose plain weight is 0 and exact one `−2^-54`) and an exact weight times a term that overflowed.

Codex rounds 1 to 3 showed why the plain recurrence is not given another way to form its weight, nor judged weight by
weight. The plain route answers bit for bit without vouching for cancellation, so a different rounding of one weight
moves a cancelling answer by the rounding of its terms (`(1 + 2^50·x³ + 0.63·2^100·x⁶)^-0.26`). Choosing the form per
weight mixed roundings across diagonals (`(1 + x + x³ + x⁵ − 0.5·x⁶ − 3.45·x⁷)^0.000100001`). `r·j + (j − k)` itself rounds
twice (`r = 1 + 2^-52`, `j = 3`, `k = 6` gives `4·2^-52` for `3·2^-52`). A weight judged by its own relative error sent
ordinary exponents such as 1/3 to the scaled route for weights that moved nothing. And a scaled step after plain ones
carried their error (`(1 + x + 0.054·x³)^0.0000300058`).

## Scope

Only the weight. Where the scaled route cannot vouch for every coefficient, the whole series falls back to the plain
route and its lost weight, as on main: a later coefficient below the normal numbers, and a bound the scaled route does not
meet (`(1 + x + 0.501·x²)^1E-17`, eleven 1s to the power 1E-17). That all-or-nothing fallback is #240.

## Tests

- `tests/engine/test_taylorTinyExponent.ts`: the issue's two series, `TAYLOR` of `(1+x)^1.2E-16`, two cases against
  mpmath (below), and a generated property against the closed form of `(A + B·x)^r` for tiny exponents of both signs,
  over inputs whose coefficients are all normal numbers (#240 excluded). Rerun with `TAYLOR_TINY_SEED=<seed>`. On main
  its cases fail.
- Codex's cancelling cases are pinned to main's answers: the exact zeros and the correctly rounded value, and the sign of
  the integer case whose exact value cancels below the rounding of its terms. Its round-3 cases (a single term past a
  weight `r·j + (j − k)` rounds wrong, and the mixed diagonals) are pinned to their exact values.
- Two pins in `tests/engine/test_taylorPowerOverflow.ts` held main's answers that came from the lost weight:
  `(1E308+1E308*x+1E308*x^2)^1E-17` answered `0` past its first coefficient, and `(1E100+1E167*x+1E210*x^3)^(1+2^-52)`
  answered `#NUM!` because `(r + 1)·1 − 2` rounded to 0. Both now answer mpmath's values, and move to the new test.
- Differentials against main, each answer measured against the truth:
  - generated series and exponents (tiny, ordinary, integer, large) against mpmath: where the answers differ, the new
    one is nearly always closer, and where it is farther it is by a few rounding units, or the true coefficient lies
    below the smallest subnormal, where neither answer holds a digit of it;
  - generated cancelling series `(1 + B·x^j + C·x^(2j))^r` with C at or near the cancelling value, against exact
    fractions: every answer is main's.
- Each part of the gate is break-checked: without it, and with the scaled route keeping plain steps after it, the new
  test goes red.
- Time: an ordinary exponent's steps are settled by the rounding bound, so it stays near main's; a tiny exponent takes
  the scaled route, which costs what it costs on main wherever main takes it, and answers where main answered 0.
