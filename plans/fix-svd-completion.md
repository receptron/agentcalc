# fix: SVD completion without a rows × rows table (#53)

## Problem

`completion` in `src/engine/functions/svd-math.ts` runs whenever a singular value is at or below σmax·ε. It built
`identity(rows)` and projected every unit coordinate vector off the basis. That is a rows × rows table, and each
projection (`residual`) recomputed `dot(unit, remaining)` once per element, so its time grew with the cube of the row
count. MSVD, MPINV, MLSTSQ, CCA, NMF and the minimum-norm OLS path all reach it on a tall rank-deficient matrix: a few
thousand rows took minutes, and tens of thousands exhaust the heap.

## Fix

- `residual` computes each projection's dot product once. Inside `map` the array it reads is the one before the map,
  so the value is the same bitwise.
- `completion` first estimates every coordinate's squared residual as 1 − Σ b_i², in rows × basis time. It projects
  only the coordinates whose estimate is within a rounding band of the largest, and picks among them with the same
  comparison as before (strictly larger wins, so the first of equals).
- The band (`TIE_ROUNDINGS` ε per row and basis vector) covers the gap between the estimate and the projected
  residual, from rounding and the basis's loss of orthogonality. The old pick is always among the projected
  coordinates, so the answer is unchanged.

## Scope

- Only `completion` and `residual`. #52 (which directions are completed) touches the same function and is not part of
  this change.
- When every coordinate ties (an all-zero matrix, or a basis whose rows all have the same weight), every coordinate is
  still projected. That costs time proportional to the row count squared, not cubed, and the memory stays linear.

## Verification

- Differential: the old file copied verbatim beside the new one, compared on whole `singularValueDecomposition`
  results over generated rank-deficient matrices. The generator covers repeated, zero, constant and scaled columns,
  all-zero matrices, near-ties and wide matrices, with integer, real and power-of-two entries. Every result was
  identical. With the band set to 0 the same run finds differences, so the band is what keeps the pick.
- `tests/engine/test_svdCompletion.ts` keeps the generator and the property: each completed column is the normalised
  residual of a coordinate whose residual is within rounding of the largest. An independent projection in the test
  checks it, together with the first-coordinate pick on a full tie and a 20,000-row matrix.
- Mutations: picking the last of equals, picking the smallest residual, or dropping the 1 − from the estimate each
  turns a test red.
