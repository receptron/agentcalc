# docs: LINPROG and MILP state the limit of rows and costs far below 1 (#111)

## Goal

Close the remainder of #111 (#358 fixed the "wrongly feasible" half) as a stated limit: the simplex's absolute 1E-9
pivot and reduced-cost tolerance may read a row or a c whose entries are all below it as zero.

## Decision

Decided with a Codex consult. PR #413 scaled such rows and costs by a power of two before the simplex; its review found
answers that were right on main and became wrong, because scaling moves numbers across the simplex's other absolute
tolerances (ratio-test ties, phase-one slack, the whole-number test), and `MILP`'s branch and bound keeps absolute 1E-6
tests of its own for whole values and for improvement. The fix that is right is relative tolerances throughout, a redesign of its numerics over LINPROG, MILP and the solve tool; its risk is far above this
edge case, so the limit is stated instead, with the workaround (scaling the row or c up, which can help but can also change the answer, so the point is to be
checked against the original program). scipy 1.18.1 with its defaults answers the same on one of the four pinned
formulas, the bounded tiny c.

## Changes

- docs/functions.md (LINPROG/MILP): the limit, its examples and the workaround.
- tests/engine/test_linearProgramTinyLimit.ts: the four formulas pinned as the documented limit, each beside its scaled
  form, which answers the optimum; and the cutoff pinned at 1E-9 (read as zero) beside 1.01E-9 (read).
- ChangeLog.

## Left out

- A relative-tolerance simplex: a separate design if it is ever wanted. PR #413 stays open, unmerged, for the owner.
