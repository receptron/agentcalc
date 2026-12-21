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
  the cells, the pivot and the factor; every term that carries a nonzero error is kept at least the smallest double. In the first solve the
  bounds decide no pivot. They say whether a point meets its rows, and whether a value is surely above 0 (normal and
  past `SURE` times its bound).
- `simplex-feasibility-math.ts` (pure): the first solve's own point is judged row by row, products formed as given
  unless one overflows; each row's excess against `1e-9 ×` its own size plus `SURE ×` the errors its values carry.
  Rounding admits a point only where main's total test also does.
- `simplex-math.ts`: one attempt is main's two-phase solve, with cleanup pivots charged to the stop. It reports a doubt: the optimum misses a row; it may be beaten (a reduced cost that is a small
  but sure gain, or one whose rounding could hide a gain past the tolerance); phase one called it infeasible with a small gain left or found a column unbounded; a ray whose
  direction has no certificate; or a ray reached from a phase-one point that missed a row.
- `simplex-scaling-math.ts` (pure): the shift to unit scale (rows, then columns, then the objective, each by a power of
  two) and the shift of the answer back. Powers of two are exact, so the feasible set is the same.
  The second solve also takes a reduced cost past its own rounding as a gain, however small.
- `simplex-certificate-math.ts` (pure): a certificate in the given program's units, each row's sum worked exactly
  (`exact-residual-math.ts`). A point needs every value ≥ 0 exactly and every row met within half a unit in the last
  place of each of its products and of the terms its bounds moved; a non-finite term refuses the row. A ray needs
  finite components ≥ 0, every row held along it exactly with right side 0, and an exactly positive gain.
- `simplex-choice-math.ts` (pure): which answer stands. The scaled answer is read back in the given units. Main's
  answer stands when nothing is in doubt. A certified scaled optimum answers a missed row (else infeasible), a doubted
  infeasible and a doubted ray. Against a possible gain, it must also surely gain; a scaled ray must be certified. A
  ray from a phase one that missed a row takes a certified optimum or a settled infeasible or ray.
- `linear-program-math.ts`: the right side shifted by lower bounds is worked exactly and rounded once, so fixed boxes
  whose values cancel do not lose the point; each shifted row keeps the size of what was moved (`shiftedSize`), so a
  fixed decimal box is judged at its stated size.
- `branch-and-bound-math.ts`: a node is pruned when its exact gain c·x − c·best is no more than the smaller of `1e-6`
  and `1e-9 ×` the Σ|cⱼ(xⱼ − bestⱼ)| it differs by, so a tiny objective is not pruned whole.
- The work budget meters each pivot as the cells of the tableau it is made on (`SimplexStop`), cleanup included; a
  stop in either solve answers limit.

## Scope

- In: the simplex behind LINPROG and MILP, and MILP's pruning, for rows, columns and objectives far from 1; the work
  budget's charge per pivot, cleanup included.
- Out: the whole-number test (`1e-6` on a whole variable's value) is a tolerance on x itself and stays absolute, as
  scipy's `mip_feasibility_tolerance` is. A program both solves get wrong stays wrong; the second solve only settles
  doubts the first one raises. Still open: a tiny gain blocked by a row whose other coefficient is huge, and a
  subnormal cost. QUADPROG, MINIMIZE and QUANTREG do not use this simplex.

## Verification

- The issue's four formulas, the MILP forms of each, the objective, column and pruning cases, and the review's cases,
  in `tests/engine/test_linearProgramming.ts`.
- A generated property there: each row of a generated program, and its objective, scaled by its own 2^k for k within
  ±`SHIFT` gives the same status, an x that meets the scaled program, and the objective times its power.
- `tests/engine/test_simplexNoise.ts` and `tests/engine/test_simplexCertificate.ts`: the error bounds, the row test,
  the certificates, the scaling and the choice, both ways.
- The work budget: a pivot on a branch is charged more than the root's, cleanup pivots are charged, and a whole search
  on free whole variables with no whole point ends in `#NUM!`.
- Old (main, verbatim) against new over generated programs, each against scipy on the unscaled program (row shifts by
  powers of two leave the feasible set exactly as it was): see the PR for the counts and the command.
- Each doubt, each branch of the choice, the cleanup charge and the relative prune were broken in turn;
  the suites fail on each.
