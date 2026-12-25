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

`blockingShareTaken` (rounding-release-math.ts): a blocking row's share within its own rounding is taken as 0, so
the row joins the working set where x already meets it. A row released at this x keeps its share, so the search
does not take a release back without x moving; that case stays with the rounding-release certificate.

## Verification

- The seed's program as a fixed test, held to the exact verdict; red without the fix.
- `blockingShareTaken` unit tests both ways: within rounding, beyond it, a released row, and non-finite shares.
- Generated programs over two seed ranges, old against new: no answer misses the exact verdict on the new search
  (one does on the old), no new error, and every answer that moves stays within a few ulps of the exact optimum.

## Not covered

A step whose share is beyond its rounding but still moves x by little more than rounding is taken as before.
