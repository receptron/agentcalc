# fix: SVD left-vector completion in time linear in the rows (#48)

## Problem

A u whose σ is at or below σmax·ε is completed from the unit coordinate vector with the largest residual off the u's
before it. The rows × rows identity is gone already (5bd5219e); what remains is time. Every coordinate whose estimated
residual lies in the tie band is projected in full, and in a tall table whose rows tie (`=MSVD(SEQUENCE(20000,2,1,0))`)
that is every coordinate, so the completion costs rows² × basis.

Keeping today's pick exactly needs every tied coordinate's full projection: the second Gram–Schmidt pass rounds over
all rows, so no shortcut reproduces it. The owner's recommended option on the issue is a different valid completion in
a tie.

## Change

- `completionCandidates` (pure, `src/engine/functions/completion-candidates.ts`): the first `limit` coordinates whose
  estimate is not below the least candidate. Off an orthonormal basis `completion` projects only those, with the limit
  a fixed count past the basis's size, along the longer side (rows for a tall table, columns completing V for a wide
  one), so a side no longer than that picks exactly as before, and a longer one does linear work. Off a basis far from
  orthonormal (the estimate untrusted) every coordinate stays eligible: two projections against correlated vectors
  need not reach their complement from just any coordinate.
- `singularValues`: the values from the same sweeps through `rightSingularVectors`, completing nothing. MRANK, MNORM
  and MCOND (orders ±2) read it.
- docs/functions.md states the completion rule and the cap; ChangeLog entry.

## Left as is

- MNULL and MORTH still take the full SVD (MORTH reads U); with the cap they are linear too.
- The untrusted-estimate case (basis far from orthonormal, near-ε columns) still projects every coordinate, so a long
  table of that kind stays quadratic: it needs columns near rounding level of the largest.

## Verification

- Old `svd-math.ts` beside the new over generated matrices (square, tall, wide, rank-deficient by repeated, zero,
  constant or scaled columns, zero rows, near-ε entries): whole `singularValueDecomposition` output identical for
  every table whose longer side is within the cap and in every untrusted case; past it only the completed vector (and
  its partner's sign) differ, orthonormal to the same rounding; `singularValues` equals the old SVD's values in every case.
- `test_svdCompletion.ts`: a tall tied table completes within a time budget the uncapped completion misses; a
  correlated near-ε table past the cap, tall and wide, completes an orthogonal vector.
- `test_completionCandidates.ts`: normal and abnormal inputs.
