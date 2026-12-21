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

- `simplex-scaling-math.ts` (pure): before solving, the program is shifted by powers of two so each row's, then each
  column's, then the objective's largest coefficient lies in [1, 2). A shift by a power of two is exact, and one that
  would lose a digit (a subnormal, an overflow) is not made, so the scaled program is the given one. The answer is
  shifted back: x by its column's power, the objective recomputed from the given costs, the prices by their row's,
  column's and the objective's powers. The simplex's fixed pivot and reduced-cost tolerances then read relative to
  each row, column and the objective.
- `simplex-feasibility-math.ts` (pure): phase one's end is judged row by row: each row's excess at phase one's point
  against `1e-9 ×` the sum of that row's own |products| and |right side|. No other row's size enters.
- `branch-and-bound-math.ts`: the objective is shifted to unit size before the search, so the node-pruning tolerance is
  relative to it; the answer's value is recomputed from the given objective.

- The work budget meters each pivot as the cells of the tableau it is made on (`SimplexStop`), not as the root
  program's size. Branch and bound adds a row per level, so a deep search on main was charged far less than it did and
  could run for hours inside its budget. This fix is needed here: a MILP whose scaled rows main wrongly judged
  infeasible answered `#NUM!` at once on main. With its rows read rightly it runs that same long search, as its unscaled
  form already did on main.

Scaling a row by a power of two now gives the same x bit for bit, and that row's marginal times the power.

## Scope

- In: the simplex behind LINPROG and MILP, and MILP's pruning, for rows, columns and objectives far from 1; the work
  budget's charge per pivot.
- Out: the whole-number test (`1e-6` on a whole variable's value) is a tolerance on x itself and stays absolute, as
  scipy's `mip_feasibility_tolerance` is. QUADPROG, MINIMIZE and QUANTREG do not use this simplex.

## Verification

- The issue's four formulas, the MILP forms of each, and the objective, column and pruning cases, in
  `tests/engine/test_linearProgramming.ts`.
- A generated property there: each row of a generated program, and its objective, scaled by its own 2^k for k within
  ±`SHIFT` gives the same x bit for bit, the objective times its power, and each marginal times its row's power over
  the objective's.
- `tests/engine/test_simplexScaling.ts`: the scaling and the row test both ways.
- The work budget: a pivot on a branch is charged more than the root's, and a whole search on free whole variables with
  no whole point ends in `#NUM!`.
- Old (main, verbatim) against new over generated programs, each against scipy on the unscaled program (row shifts by
  powers of two leave the feasible set exactly as it was): see the PR for the counts and the command.
