# A power with a tiny exponent keeps it in the recurrence's weight (#170)

## Problem

`powerFromNonzero` (`taylor-series-math.ts`) weights each term of p_k by `(r + 1)·j − k`. For a tiny r, `r + 1` keeps
none of r's digits (`1 + 1.2e-16` is `1.0000000000000002`), so the weight loses r: `powerSeries([1, 1], 1.2e-16)`
answered a slope of `2.220446049250313e-16` where the true one is `1.2e-16`, and `TAYLOR` of `(1+x)^1.2E-16` with it.

## Fix

The plain recurrence keeps main's weight `(r + 1)·j − k`, so every answer it gives is main's bit for bit. What changes
is when it answers. Like a product that loses bits below the normal numbers, a step whose weights are off
`r·j + (j − k)` by more than `SCALED_ERROR_LIMIT` of the step's own size has not kept its precision
(`weightsKeepPrecision`): Σ |Δw_j|·|a_j·p_{k−j}| against Σ |w_j·a_j·p_{k−j}|. The plain step's rounding is in proportion
to that size; a weight off by less is tolerated, as main tolerates it (a step is "kept" when it meets this threshold,
not when it is exact). One off by more has lost the digits of r it carries. The series then takes the scaled route, which forms each weight from `r·j` and `j − k` with one rounding
(`powerWeight`), takes every step from the first (no plain coefficient carries the plain weights' error into a scaled
one), and answers where it can vouch for every coefficient; where it cannot, main's plain answer stands.

Which orders take the scaled answer is a permission, not a list of cases (`lostWeights`): an order takes it only if its
own step lost a weight, or it reads, through a term a_j ≠ 0, an order that did. Every other order keeps main's answer,
whichever route main took for it (the plain recurrence, or main's own scaled route after another loss). Codex rounds 5
to 7 found three orders made worse by a retry they did not depend on (the step's sum, an earlier order, a later one);
the rule says what may change, so an order no lost weight reaches cannot.

A marked order keeps main's answer too where main's answer lies within the scaled route's bound for it (`withinBound`):
the bound vouches for both, and main's is the answer a user already has. Round 8 found orders a lost weight reaches only
through terms that move them by less than the scaled route's own rounding, and the scaled answer was the farther one.
So `powerFromNonzero` works out main's answer for every order (its plain route, or its scaled route past a loss) and the
vouched one, and takes the vouched answer only for a marked order main's answer falls outside its bound.

The scale is the terms' sizes, not the step's sum: a sum that cancels is main's to answer, and no reason to leave the
plain route. So an ordinary exponent, whose weights round at the level of the step's own rounding, answers as on main.

How the gate measures:

- Δw_j is bounded from the exact errors of the plain weight's three roundings (`twoSum`, `twoProduct`); it is 0 only
  where the plain weight is exact, and then the step needs no comparison. Outside the range where Dekker's product is
  exact it is bounded by a few roundings of the weight's parts (`outsideExactProduct`), which a huge exponent's weight
  meets at once, so such a step settles in doubles.
- The comparison is worked in doubles where no product in it leaves the normal numbers, else in scaled arithmetic, so a
  distance below the smallest double (`(1E-100 + 1E-300·x)^1E-30`) still counts. The terms are shifted so the largest
  lands near the top of the doubles; a term the shift leaves below the normal numbers counts at the smallest normal size,
  an overestimate of a move far too small to decide the comparison, rather than sending the step to scaled arithmetic. Either is a comparison to within a few
  roundings, which the limit's size makes immaterial.
- A term with a 0 factor takes no part.
- Only steps before the first that loses precision another way (overflow, bits below the normal numbers) are judged:
  their sums need not be numbers. Where main answers a series, an order from that step on changes only if it depends on
  a lost weight, as before it (round 10: `(1E-200 + 1E-100·x³ + 1E-124·x⁷ + 1E-124·x⁸)^(1+2^-52)` keeps main's orders 7
  and 8). Where main has no series (a coefficient that is not a number), such an order is not known to be kept, so where
  a weight was lost it may take the scaled answer too, by the same bound rule: main's answer there can be no answer at all (round 9:
  `(6E307 + 1E308·x² + 6E307·x³)^1E-17`, where main's series ended in NaN and a partial repair would have spilled 0 for
  x³).

Codex rounds 1 to 5 showed why the plain recurrence is not given another way to form its weight, nor judged weight by
weight. The plain route answers bit for bit without vouching for cancellation, so a different rounding of one weight
moves a cancelling answer by the rounding of its terms (`(1 + 2^50·x³ + 0.63·2^100·x⁶)^-0.26`). Choosing the form per
weight mixed roundings across diagonals (`(1 + x + x³ + x⁵ − 0.5·x⁶ − 3.45·x⁷)^0.000100001`). `r·j + (j − k)` itself rounds
twice (`r = 1 + 2^-52`, `j = 3`, `k = 6` gives `4·2^-52` for `3·2^-52`). A weight judged by its own relative error sent
ordinary exponents such as 1/3 to the scaled route for weights that moved nothing. A scaled step after plain ones
carried their error (`(1 + x + 0.054·x³)^0.0000300058`). The gate, worked in doubles, underflowed to accept a lost slope,
and judged a step after an overflow against a sum that was not a number. And measured against the step's sum, it sent
ordinary exponents to the scaled route wherever a sum cancelled, for answers no better and many times slower.

## Scope

Only the weight. Where the scaled route cannot vouch for every coefficient, the whole series falls back to the plain
route and its lost weight, as on main: a later coefficient below the normal numbers, and a bound the scaled route does not
meet (`(1 + x + 0.501·x²)^1E-17`, eleven 1s to the power 1E-17). That all-or-nothing fallback is #240.

A marked order whose main answer lies within the scaled bound keeps it, though the scaled answer may be closer: the
bound vouches for both, and neither is closer in every case. Choosing between them needs more precision than either
has; that is #253.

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
- Each part of the gate is break-checked: without it, with the scaled route keeping plain steps after it, with every
  step judged, and with the double or the scaled comparison accepting every step, the new test goes red. Settling in
  doubles first and skipping exact weights are speed only: without either the suite stays green.
- Time: a step whose every weight is within the limit of its own size passes at once; the rest cost a few doubles per
  term, the largest term normalized and every term shifted by the same power of two, so that small coefficients settle
  there too. Counted rather than timed (the machine's load makes timings meaningless): the ordinary-exponent cases of
  Codex's rounds take no scaled comparison and no scaled pass; only genuine losses take one of each. A tiny exponent takes the scaled
  route, which costs what it costs on main wherever main takes it, and answers where main answered 0. Where an ordinary
  exponent's weight is lost (a sparse series whose weight r·j + (j − k) is near 0, such as `(1 + x^12)^3` to the 1/3) the
  scaled route is tried, and where it cannot vouch main's answer stands, at the cost of the attempt.
