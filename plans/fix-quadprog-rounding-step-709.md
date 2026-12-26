# fix: QUADPROG steps no further than rounding to a row it already meets (#709)

## Problem

`test_quadraticProgram.ts`'s generated programs failed at seed 169072: the answer missed the exact optimum
well past the verdict's allowance on Q·x and the objective.

## Cause

The optimum is a degenerate vertex: both equalities, x0's and x1's upper bounds and the second inequality all meet
there. The search starts within rounding of it, holds x0's bound, releases it, and steps along the equalities'
null space. The second inequality blocks that step at a share shorter than the share's own rounding, so x is moved by
rounding alone, off the vertex. With the row then held, the working set is a vertex and the search stops there.

## Fix

The rule is stated as what is PERMITTED, after eight review rounds each found a counterexample to a list of bad
cases. A blocking row's share is taken as 0 (`blockingShareTaken`, rounding-release-math.ts; `endsAtHeldVertex`,
active-set-math.ts) only as the search's last move, x its answer, which is where all of these hold:

- the share is positive and within its own rounding, and the row was not released at this x;
- its move along the step stays within the rounding each entry of x already carries (its drift);
- QUADPROG's certification is on (`isExactProgram` given and not already false), and the working rows with the
  blocker number as many as the variables;
- at x held at its bounds, with the blocker joined, no working inequality's multiplier leaves and the objective is
  finite (`answersAt`), so the search answers x at its next move, cannot cycle from there, and x is an answer
  QUADPROG can return;
- the blocker passes exactly through the vertex the rows held and released at x define, x lies within
  `VERTEX_SLACK_BITS` of it, and the step moves no coordinate of x toward it (`meetsHeldVertex`,
  exact-vertex-math.ts: fraction-free elimination and Cramer's rule over the doubles as stored);
- that vertex is an exact KKT point of the exact program with the working rows and the blocker held
  (`isExactKktAt`, exact-vertex-kkt-math.ts).

Every other share is main's. This rejects some shares that would be safe to zero; such a step moves x by its
rounding, as on main. The cheap conditions are checked first, so the exact work runs only where it could zero a
share, and `isExactProgram` is asked at most once per search on every path.

## Verification

- The seed's program as a fixed test, held to the exact verdict; red without the fix.
- A program where x is within rounding of the exact minimum's vertex but the rounded multipliers at x release a
  bound: zeroed, the search cycled to #NUM!; the multiplier check made always true turns it red.
- Seed 169072's rows scaled by 2⁵¹² with a linear objective just below the largest double at the vertex: zeroed, the
  objective at x overflowed to #NUM! where main answers; the finiteness check removed turns it red.
- `activeSetSearch` asks `isExactProgram` once on a path that reaches the release certificate. Both places that ask
  read it through `isExactProgramOf`; no fixture found makes the share check ask first and the certificate later.
- Ten programs where a share within its rounding is a real move (an exact half step in y; a rounding bound that
  overflows; drift from an earlier move covering a later one; a move of a few ulps past the vertex; x short of a
  vertex its opposite row meets; a step of a few ulps toward the vertex that a later row amplifies, at two slacks; a step that crosses the vertex; a step that moves one coordinate toward it; seed 169072 with a row that amplifies a slack),
  held to the exact verdict with the certification QUADPROG uses. The vertex condition always met or never met, the
  direction check removed, replaced by comparing the step's end with x, or by the step's direction as a whole, and the exact KKT check made always true or never true, each turns one of these tests red; x's distance from the vertex is a second guard
  that only the unit tests reach.
- `exactRank` and `meetsHeldVertex` unit tests both ways; `isExactKktAt` both ways (`test_exactVertexKkt.ts`).
- test_quadraticProgram.ts solves its generated programs and the seed-169072 program with the option QUADPROG
  passes (`AS_QUADPROG`), so they test QUADPROG's own search; without it no share is zeroed, as on main.
- `blockingShareTaken` unit tests both ways: within rounding, beyond it, a released row, and non-finite shares.
- Generated programs over two seed ranges, old against new: no answer misses the exact verdict on the new search
  (one does on the old), no new error, and every answer that moves stays within a few ulps of the exact optimum.

## Not covered

A step whose share is beyond its rounding but still moves x by little more than rounding is taken as before.
