# Fix: LINPROG and MILP misjudge rows far from 1 (#111)

## Problem

LINPROG's and MILP's simplex (`simplex-math.ts`) used fixed tolerances on numbers whose scale the user chooses:

- Phase one's total infeasibility was compared with `1e-9 × max(1, largest |rhs| of any row)`. One large right side,
  such as a box of 1E10, let every other row miss by up to that share of it:
  `=LINPROG(0,,,{1;1},{0;1},{0,1E10})` answered x = 0 for x = 0 and x = 1 at once.
- A pivot entry, a ratio-test entry and a reduced cost had to pass `1e-9` absolutely. A row whose coefficients are all
  tiny never pivoted, so `=LINPROG(0,,,1E-10,1E-8)` was `#NUM!`; an objective whose costs are all tiny never entered,
  so `=LINPROG(-1E-12,,,,,{0,1})` stopped at x = 0.
- Branch and bound pruned a node whose value beat the best by less than `1e-6`, absolutely, so
  `=MILP({-1E-12,-2E-12},{1,1},{1.5},,,,{1,1})` answered x = (0, 0).

MILP's rows go through the same simplex, so it answered the issue's shapes the same wrong way.

## Change

The given program is solved first, with main's pivot decisions unchanged. Its answer is then checked; only an answer in
doubt is weighed against a second solve of the same program shifted to unit scale by powers of two.

- `simplex-noise-math.ts` (pure): each tableau cell carries an error bound, first order in the unit roundoff. A cell as
  given is exact; dividing the pivot row and subtracting a multiple of it add their own rounding and carry the errors of
  the cells, the pivot and the factor. The bounds decide no pivot. They say whether a point meets its rows, and whether
  a value is surely above 0 (normal and past `SURE` times its bound).
- `simplex-feasibility-math.ts` (pure): a point is judged row by row. Each row's excess is measured against `1e-9 ×`
  the larger of its |right side| and the sum of its |products|, in units of its own largest term, plus `SURE ×` the
  errors its values carry. A value may not sit below 0 past the tolerance and its bound. Rounding admits a point only
  where main's total test also does, so it never accepts a point main refused.
- `simplex-math.ts`: one attempt is main's two-phase solve, with cleanup pivots charged to the stop. It reports a doubt: the optimum misses a row; it may be beaten (a reduced cost that is a small
  but sure gain, one whose rounding could hide a gain past the tolerance, or a row the tableau holds tight that is not
  tight at the answer); phase one called it infeasible with a small gain left or at a point that misses a row; or a ray
  has an entry above 0 that the ratio test ignored.
- `simplex-scaling-math.ts` (pure): the shift to unit scale (rows, then columns, then the objective, each by a power of
  two) and the shift of the answer back. Powers of two are exact, so the feasible set is the same.
  The second solve also takes a reduced cost past its own rounding as a gain, however small.
- `simplex-choice-math.ts` (pure): which answer stands. Main's answer stands when nothing is in doubt. Against a missed
  row, the scaled answer stands if it meets every row, else infeasible. Against a doubted infeasible, only a sound
  scaled optimum. Against a doubted ray, only a scaled optimum in no doubt. Against a possible gain, a sound scaled
  optimum surely higher (its gain past the rounding of the terms it differs by), or a sure scaled ray.
- `branch-and-bound-math.ts`: a node is pruned when it beats the best by no more than the smaller of `1e-6` and
  `1e-9 ×` the Σ|cⱼ(xⱼ − bestⱼ)| it differs by, so a tiny objective is not pruned whole.
- `linear-program-math.ts`: the rounding of shifting a row by the variables' lower bounds is carried as the row's
  right-side error.
- The work budget meters each pivot as the cells of the tableau it is made on (`SimplexStop`), cleanup included.

## Verification

- The issue's four formulas, the MILP forms of each, the objective, column and pruning cases, and the review's cases,
  in `tests/engine/test_linearProgramming.ts`.
- A generated property there: each row of a generated program, and its objective, scaled by its own 2^k for k within
  ±`SHIFT` gives the same status, an x that meets the scaled program, and the objective times its power.
- `tests/engine/test_simplexNoise.ts`: the error bounds, the row test, the scaling and the choice, both ways.
- The work budget: a pivot on a branch is charged more than the root's, cleanup pivots are charged, and a whole search
  on free whole variables with no whole point ends in `#NUM!`.
- Old (main, verbatim) against new over generated programs, each against scipy on the unscaled program (row shifts by
  powers of two leave the feasible set exactly as it was): see the PR for the counts and the command.
- Each doubt, each branch of the choice, the cleanup charge and the relative prune were broken in turn;
  the suites fail on each.
