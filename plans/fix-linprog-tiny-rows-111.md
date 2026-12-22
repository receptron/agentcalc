# Fix: LINPROG and MILP read rows and costs below the simplex's tolerance as zeros (#111, remainder)

## Problem

#358 fixed the "wrongly feasible" half of #111. Left open: `=LINPROG(0,,,1E-10,1E-8)` is `#NUM!` where x = 100, and
`=LINPROG(-1E-12,,,,,{0,1})` answers 0 where x = 1. The simplex compares pivots and reduced costs with an absolute
1E-9, so a row whose every coefficient is below it cannot be pivoted on (phase one reads it as unmeetable), and costs
all below it never enter.

## Decision (with a Codex consult)

Scaling every row and the objective to a largest entry near 1 was rejected: scaling a large row down pushes its
small entries below the tolerance and makes right answers wrong (`=LINPROG({1E12,-1},,,,,{0,1})`,
`=LINPROG({-1,0},{1,1E12},1)`). Only what the simplex would read as all zeros is scaled, and only up.

## Change

- `linear-program-scaling-math.ts` (pure): `upscaleExponent` is the power of two that brings entries all below
  `SIMPLEX_TOLERANCE` to a largest near 1, else 0; `scaledUpProgram` applies it to each row (coefficients and right
  side) and to the objective, leaving everything else as the same numbers; `unscaledPrices` turns the duals back.
- `linear-program-math.ts`: the simplex (and branch and bound) runs on the scaled program; x, c·x and #358's stated-row
  judge are worked from the given program.

## Scope

- A coefficient below the tolerance beside larger ones in its row or in c is still read as 0: that is the pivot
  rule's own limit, not changed here. Rays and MILP's absolute prune margin follow the scaled objective, so an all-tiny
  objective is judged near 1; a mixed one is not.
- scipy's HiGHS answers 0 on the two LINPROG cases (its tolerances read the row as met at 0 and the cost as none);
  the engine now answers the program's own optimum. On `MILP` with tiny costs it now agrees with scipy.

## Verification

- Old (origin/main) against new over the generator in `test_linearProgramming.ts`: every answer identical.
- The same programs with rows and c each scaled, at random, by 2^-k far below the tolerance: judged against the
  unscaled program's optimum (objective scaled back), old against new (counts in the PR).
- Tests in `test_linearProgramming.ts`: the issue's cases, the duals' units, the consult's counterexamples kept, a
  tiny infeasible row still `#NUM!`.
