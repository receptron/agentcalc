# docs: LINPROG and MILP state the limit of rows and costs far below 1 (#111)

## Goal

Close the remainder of #111 (#358 fixed the "wrongly feasible" half) as a stated limit: the simplex's absolute 1E-9
pivot and reduced-cost tolerance reads a row or a c whose entries are all below it as zero.

## Decision

Decided with a Codex consult. PR #413 scaled such rows and costs by a power of two before the simplex; its review found
answers that were right on main and became wrong, because scaling moves numbers across the simplex's other absolute
tolerances (ratio-test ties, phase-one slack, the whole-number test). The fix that is right is a simplex with relative
tolerances throughout, a redesign of its numerics over LINPROG, MILP and the solve tool; its risk is far above this
edge case, so the limit is stated instead, with the workaround (scale the row or c up). scipy's `linprog` answers the
same on two of the four pinned formulas.

## Changes

- docs/functions.md (LINPROG/MILP): the limit, its examples and the workaround.
- tests/engine/test_linearProgramming.ts: the four formulas pinned as the documented limit, each beside its scaled
  form, which answers the optimum.
- ChangeLog.

## Left out

- A relative-tolerance simplex: a separate design if it is ever wanted. PR #413 stays open, unmerged, for the owner.
