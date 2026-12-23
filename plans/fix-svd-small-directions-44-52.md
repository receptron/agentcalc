# Fix: the SVD resolves singular values and directions far below the largest (#44, #52)

## Problem

- #44: the one-sided Jacobi sweeps skipped a rotation whose cross product fell below an absolute floor, ε² times the
  matrix's squared size. Columns far below the largest were never turned to orthogonal, so their singular values
  carried an error near ε·σmax: `=MCOND({1,0,0;0,1E-17,1E-17;0,0,0})` gave 1E17 where numpy gives inf, and
  `=MORTH({1,0,0;0,1E-15,4E-17;0,0,1E-15},1.01E-15)` one column where scipy gives two.
- #52: `leftVectors` completed every left vector whose σ is at or below σmax·ε with a coordinate vector, even an
  accurate one: `=MSVD({2^54,0,0;0,0,1})` answered the second right vector e2, not e3, and NMF's nndsvd start
  inherited it (scikit-learn's components differ). With the absolute floor, the tiny block of
  `NMF({2^p,0,0;0,a,a/2;0,0,a/2},2)` (a = 2^-36) was not rotated either, so #52's second example needs #44's change.

The two are right or wrong together: keeping a small direction is right only once the sweeps turn small columns on
their own cosine.

## Change

- `svd-math.ts`: every SVD uses the pairwise test (`rotateOnOwnCosine`, which IMPUTE's BayesianRidge already used, with #90's `crossBar` and `makesProgress`):
  |γ| against the rounding of the pair's own dot product, with no floor from the rest of the matrix. The matrix-floor
  `rotate` and the `RotationFloor` option are removed.
- `rotationRounding.ts` (new, pure): an estimate of each work column's rounding, carried through every rotation from the
  two columns' estimates and lengths before it, starting from what the power-of-two shift did not keep exactly.
- `leftVectors`: a column below σmax·ε is kept as computed when it is far longer than its estimate (`isResolved`) and
  orthogonal to every vector kept before it; the others are completed afterwards, off every kept vector and the
  completions before them (#48's rule otherwise unchanged).
- `sweptTall`: the shift, sweep and estimates the three tall entry points shared as copies.

## Decisions

- Codex consult (#52): keep below the floor by (A) orthogonality alone, (B) a rounding estimate plus orthogonality, or
  (C) exact orthogonality. Chosen B: A kept rounding noise as directions (a table with a repeated column lost #48's
  deterministic completion), C misses directions resolved by rotation.
- #44's first report (random rank-deficient real matrices whose noise σ passed numpy's cutoff) no longer reproduces on
  main: no generated case differed from numpy's rank before or after. The structured cases in its comment do.

## Verification

- Old (#90's `svd-math.ts`) and new side by side over generated small matrices (dense, repeated or scaled column, zero
  column, outer product, column scales far apart, exact structure, entries near ε): dense, zero-column and near-ε ones
  answer digit for digit as before. Where answers differ, U and V are never further from orthonormal and A is never
  reconstructed worse than before; an outer product's U is unchanged and only its rounding-level values and its
  null-space V move, as the sweeps now keep turning those columns. No generated matrix failed to settle (`#NUM!`).
- Before #90 the changed directions (exact structure, column scales far apart) were compared with mpmath's 120-digit
  SVD and were never further from it than main's.
- `tests/tools/generate_svd_small_directions_reference.py` → `tests/engine/fixtures/svd-small-directions-reference.json`
  (mpmath SVD, scikit-learn NMF, scipy orth / null_space, numpy cond); `tests/engine/test_svdSmallDirections.ts`.
- `tests/engine/test_svdCompletion.ts`: a completed vector is now one that is not the matrix's own direction A·v/σ, and
  is completed off every kept vector; a new generated check pins that tables with a repeated or tripled column still
  complete every vector below σmax·ε.
