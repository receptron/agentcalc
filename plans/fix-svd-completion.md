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
  residual that rounding makes. The estimate assumes an orthonormal basis, and the basis is not always one: Jacobi
  stops rotating at a rounding floor, so columns near ε in size can be left far from orthogonal. So the basis's
  departure from orthonormal is measured (its count times the largest |b_i·b_j − δ_ij|). When a few times that
  departure exceeds the band, the estimate is not trusted and every coordinate is projected, as before, one at a time.

## Scope

- Only `completion` and `residual`. #52 (which directions are completed) touches the same function and is not part of
  this change.
- Cost of one completion, for m rows, b vectors before it and k coordinates projected: time in proportion to
  m·b·(k + b), and extra memory in proportion to m beside the basis. For a fixed column count, k is a handful except on
  ties: when every coordinate ties (an empty basis, as for an all-zero matrix, or a basis whose rows all weigh the same), and when the basis is
  not trusted, k is every row, so time grows with m² rather than m³ and memory stays linear. On a square matrix the
  basis itself grows with m, so a full tie there stays cubic for one completion. An empty basis (an all-zero matrix)
  ties every coordinate too. Rows whose weights differ by less than the band (a long, slowly varying column) keep
  many coordinates as candidates, in proportion to how many fall inside it. The departure check costs b²·m.

## Verification

- Differential: the old file copied verbatim beside the new one, compared on whole `singularValueDecomposition`
  results over generated rank-deficient matrices. The generator covers repeated, zero, constant and scaled columns,
  all-zero matrices, near-ties and wide matrices, with integer, real and power-of-two entries, and blocks of entries
  near ε beside a 1 at scales down to subnormal and up near overflow. Every result was identical. Without the
  departure check the near-ε blocks differ, and with the band set to 0 the other matrices do.
- `tests/engine/test_svdCompletion.ts` keeps the tall and square part of that generator, at ordinary scales, and the property: each completed column is the normalised
  residual of a coordinate whose residual is within rounding of the largest, checked by the test's own projection. Named
  matrices pin the exact coordinate: an exact tie and near ties off a vector, and a near-ε block whose basis is far from
  orthogonal. A 20,000-row matrix checks the cost.
- The old code passes the named matrices. Picking the last of equals, or dropping the departure check, turns one red.
