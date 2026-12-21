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

The given program is solved as given; nothing is rescaled.

- `simplex-noise-math.ts` (pure): each tableau cell carries an error bound, first order in the unit roundoff. A cell as
  given is exact. Dividing the pivot row and subtracting a multiple of it add their own rounding and carry the errors
  of the cells, the pivot and the factor. A value counts as positive once it passes the fixed `1e-9`, as on main, or
  once it is `SURE` times its own bound. A ratio tie needs both: within `1e-9` and within `SURE` times the two ratios'
  bounds, so a tie never picks a ratio surely larger than another.
- `simplex-math.ts`: the entering reduced cost, the ratio-test entry, the ratio tie and the cleanup pivot use those
  decisions. Artificials still basic after phase one have their right side set to 0 before cleanup, and each cleanup
  pivot is charged to the stop.
- `simplex-feasibility-math.ts` (pure): phase one's end is judged row by row: each row's excess at phase one's point
  against `1e-9 ×` the larger of its |right side| and the sum of its |products|, plus `SURE ×` the sum of
  |coefficient| × the error bound of each value. Terms are divided by the row's largest before summing, so nothing
  overflows; a term that is not finite fails the row. No other row's size enters.
- `branch-and-bound-math.ts`: a node is pruned when it beats the best by no more than the smaller of `1e-6` and
  `1e-9 ×` its own Σ|cⱼxⱼ|, so a tiny objective is not pruned whole.
- The work budget meters each pivot as the cells of the tableau it is made on (`SimplexStop`), not as the root
  program's size. Branch and bound adds a row per level, so a deep search on main was charged far less than it did and
  could run for hours inside its budget; with rows read rightly some generated MILPs reach those searches.

## Scope

- In: the simplex behind LINPROG and MILP, and MILP's pruning, for rows, columns and objectives far from 1; the work
  budget's charge per pivot, cleanup included.
- Out: the whole-number test (`1e-6` on a whole variable's value) is a tolerance on x itself and stays absolute, as
  scipy's `mip_feasibility_tolerance` is. The fixed `1e-9` still counts a value as positive on its own, so a value that
  is past it but within its rounding is read as main read it. QUADPROG, MINIMIZE and QUANTREG do not use this simplex.

## Verification

- The issue's four formulas, the MILP forms of each, the objective, column and pruning cases, and the review's cases,
  in `tests/engine/test_linearProgramming.ts`.
- A generated property there: each row of a generated program, and its objective, scaled by its own 2^k for k within
  ±`SHIFT` gives the same status, an x that meets the scaled program, and the objective times its power.
- `tests/engine/test_simplexNoise.ts`: the error bounds, the decisions and the row test both ways.
- The work budget: a pivot on a branch is charged more than the root's, cleanup pivots are charged, and a whole search
  on free whole variables with no whole point ends in `#NUM!`.
- Old (main, verbatim) against new over generated programs, each against scipy on the unscaled program (row shifts by
  powers of two leave the feasible set exactly as it was): see the PR for the counts and the command.
