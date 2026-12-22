# Fix: the SVD's rotation allowance grows with rows of zeros (#90)

## Problem

The one-sided Jacobi SVD (`svd-math.ts`) skips a rotation when |γ| ≤ ε · rows · √(αβ) (the pairwise floor uses the
same rows factor). A row that is 0 in both columns of the pair adds an exact 0 to γ and stays 0 under every rotation of that pair,
yet it widened the allowance, so a table followed by rows of zeros could leave a pair unrotated and answer other
singular vectors. NMF's nndsvd start inherits this: `NMF` of `{1.44E-12,1.44E-24;1.44E-24,1.44E-12}` alone answers
components `{0,0}`, as scikit-learn does, but followed by rows of zeros to row 16384 it answered `{1.2E-6, 4.8E-16}`.

## Change

- `src/engine/functions/pairSupport.ts` (new, pure): `pairSupport`, the rows where either column of a pair is not 0;
  `touchesSubnormals`, whether an entry of the pair or a product of two is below the normal range; and
  `subnormalRounding`, the absolute rounding γ carries there. Without that absolute term a pair whose entries reach the
  subnormals can be rotated back and forth by rounding alone once fewer rows count (found in review).
- `rotate` and `rotateOnOwnCosine` count `pairSupport` rows in place of the column length, multiplied in the same
  order as before; `rotateOnOwnCosine` adds `subnormalRounding` only for a pair that `touchesSubnormals`, and does not
  apply a rotation whose sine is below the normal range (it cannot turn the pair to its own rounding, and once swapped
  two entries back and forth: found in review).

## Scope

- Every SVD consumer (MSVD, NMF's start, PCA, the pseudo-inverses, CCA, BayesianRidge's kept SVD) goes through these
  two tests. A pair compared with no row 0 in both its columns and no entry or product below the normal range is
  judged exactly as before. Where the pair does reach the subnormals, a cosine within their absolute rounding is left
  unturned (`{1, 3·2^-1074; 0, 2^-1022}` keeps a cosine of a few ε that the old test turned). The count is taken at
  each comparison, so the rotation test can still decide differently where the power-of-two shift (an entry far below
  the largest rounding to 0) or a rotation leaves two columns sharing an exact zero row; with two close singular values
  that can turn the vectors far (`{2, 2.5ε; 2.5ε, 2; 2^-1074, 2^-1074}`: V from the identity to 45°).
- Left out: the rank cutoffs that scale with the rows (`max(m, n)·ε`), which mirror numpy's defaults; the absolute
  rounding floor of the matrix kind, which does not count rows (#44).

## Verification

- Old and new side by side over generated tables (dense, sparse, low rank, scaled, near-identity, with zero rows):
  the only tables that differ have a pair sharing a zero row.
- Generated tables padded with zero rows: the old code moved values or V on a large share, the new code on none.
- `tests/engine/test_svdZeroRows.ts`: numpy and scikit-learn references from
  `tests/tools/generate_svd_zero_rows_reference.py`; the padding property for both rotation kinds on tall tables
  (values and unsigned V: a completed left vector can take a zero row's coordinate, and V's signs follow U's); a pair
  reaching the subnormals that must settle; and two pairs at the allowance's edge judged as before (found in review).
