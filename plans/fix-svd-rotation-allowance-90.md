# Fix: the SVD's rotation allowance grows with rows of zeros (#90)

## Problem

The one-sided Jacobi SVD (`svd-math.ts`) skips a rotation when |γ| ≤ ε · rows · √(αβ) (the pairwise floor uses the
same rows factor). A row that is 0 in both columns of the pair adds an exact 0 to γ and stays 0 under every rotation,
yet it widened the allowance, so a table followed by rows of zeros could leave a pair unrotated and answer other
singular vectors. NMF's nndsvd start inherits this: `NMF` of `{1.44E-12,1.44E-24;1.44E-24,1.44E-12}` alone answers
components `{0,0}`, as scikit-learn does, but followed by rows of zeros to row 16384 it answered `{1.2E-6, 4.8E-16}`.

## Change

- `src/engine/functions/pairSupport.ts` (new, pure): `pairSupport`, the rows where either column of a pair is not 0,
  and `dotRounding`, γ's rounding over those rows: ε of the two lengths per row, plus the absolute rounding of entries
  and products below the normal range. Without that absolute term a pair whose entries reach the subnormals can be
  rotated back and forth by rounding alone once fewer rows count (found in review).
- `rotate` counts those rows in place of the column length; `rotateOnOwnCosine` compares |γ| with `dotRounding`.

## Scope

- Every SVD consumer (MSVD, NMF's start, PCA, the pseudo-inverses, CCA, BayesianRidge's kept SVD) goes through these
  two tests. A pair compared with no row 0 in both its columns is judged exactly as before (the subnormal term moves
  nothing above the normal range). The count is taken at each comparison, so a table can still move within rounding
  where the power-of-two shift (an entry far below the largest rounding to 0) or a rotation leaves two columns sharing
  an exact zero row.
- Left out: the rank cutoffs that scale with the rows (`max(m, n)·ε`), which mirror numpy's defaults; the absolute
  rounding floor of the matrix kind, which does not count rows (#44).

## Verification

- Old and new side by side over generated tables (dense, sparse, low rank, scaled, near-identity, with zero rows):
  the only tables that differ have a pair sharing a zero row.
- Generated tables padded with zero rows: the old code moved values or V on a large share, the new code on none.
- `tests/engine/test_svdZeroRows.ts`: numpy and scikit-learn references from
  `tests/tools/generate_svd_zero_rows_reference.py`, the padding property for both rotation kinds (values and V; a
  completed left vector can take a zero row's coordinate), and a pair reaching the subnormals that must settle.
