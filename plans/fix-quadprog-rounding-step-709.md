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

`blockingShareTaken` (rounding-release-math.ts): a blocking row's share is taken as 0, so the row joins the working
set where x already meets it, only where the share is positive and within its own rounding, its move along the step stays within
the rounding each entry of x already carries (its drift), and the row passes exactly through the vertex the rows
held and released at x define (`meetsHeldVertex`, exact-vertex-math.ts: the held normals have full rank and neither
the right-hand sides nor the blocker raise it, by fraction-free elimination over the doubles as stored, and x lies
within a few dozen ulps of that vertex's largest coordinate, the vertex found exactly by Cramer's rule, and the step
moves no coordinate of x toward that vertex's, as a later row can weigh one coordinate alone). Any other
share is taken as before: a share within its rounding can still be a real move (a small slack over a small approach,
a rounding bound that passes the doubles, drift an earlier move left that covers a later one, or x still a real move
short of a vertex the blocker meets, a step of a few ulps toward the vertex that a later row amplifies, one that crosses the vertex, or one that moves one coordinate toward it while the whole moves away). A row released at this x keeps its share, so the search
does not take a release back without x moving; that case stays with the rounding-release certificate.

## Verification

- The seed's program as a fixed test, held to the exact verdict; red without the fix.
- Nine programs where a share within its rounding is a real move (an exact half step in y; a rounding bound that
  overflows; drift from an earlier move covering a later one; a move of a few ulps past the vertex; x short of a
  vertex its opposite row meets; a step of a few ulps toward the vertex that a later row amplifies, at two slacks; a step that crosses the vertex; a step that moves one coordinate toward it),
  held to the exact verdict with the certification QUADPROG uses. The vertex condition always met or never met, the
  direction check removed, replaced by comparing the step's end with x, or by the step's direction as a whole, each turns one of these tests red; x's distance from the vertex is a second guard
  that only the unit tests reach.
- `exactRank` and `meetsHeldVertex` unit tests both ways.
- `blockingShareTaken` unit tests both ways: within rounding, beyond it, a released row, and non-finite shares.
- Generated programs over two seed ranges, old against new: no answer misses the exact verdict on the new search
  (one does on the old), no new error, and every answer that moves stays within a few ulps of the exact optimum.

## Not covered

A step whose share is beyond its rounding but still moves x by little more than rounding is taken as before.
