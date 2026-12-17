# PLS and CCA: sum each block's means and spreads in numpy's order (#59)

## Problem

scikit-learn centres and scales a block with `X.mean(axis=0)` and `(X - mean).std(axis=0, ddof=1)`. numpy adds a
one-column table pairwise (the run is contiguous) and each column of a wider table row by row, from the top. The engine
took every mean from the top and every spread pairwise, so it disagreed both ways:

- one X column of four 2^52 and four 2^52+2: numpy's mean is 2^52+1, the engine's 2^52, and the first four x scores
  were 0 where scikit-learn's are −0.935;
- a wider block: the spreads differ in the last bits.

## Change

- `numpyColumns.ts` (new, pure): `numpyColumnMeans` and `numpyColumnStds`, each column summed by numpy's rule for the
  block's width. Means stay overflow-safe (`overflowSafe`) and a column of one repeated value keeps its value exactly
  (`meanSummedBy`), as `mean` did.
- `numpyColumnStds` divides by n − ddof or 0, whichever is larger, as numpy does: an empty column is NaN and one no
  longer than ddof infinite. `numpyStd` keeps its old division; PLS and CCA never reach either case (`plsFit` needs
  two rows).
- `numpy-sum.ts`: `stdSummedBy(sum)` is numpy's std with the sums taken by `sum`; `numpyStd` is it with `numpySum`.
- `scaledBlock` (`pls-math.ts`) takes its means and spreads from `numpyColumns.ts`.

## Not changed

- A constant column is still centred to exactly 0 and divided by 1, where numpy may leave rounding.
- The order is numpy's for a table held in rows (C order), which is how a sheet's rows reach scikit-learn.

## Verification

- `tests/tools/generate_numpy_axis_reference.py` writes `numpy-axis-reference.json`: the issue's tables and drawn tables
  of one, two and three columns, some past numpy's block of 128, each one where the order changes a mean or a spread.
  `test_numpyColumns.ts` matches numpy to the bit; it is red when every width is summed pairwise, from the top, or the
  rule is reversed.
- `generate_cca_nmf_reference.py` appends the issue's CCA case after its draws (the earlier cases are unchanged);
  `test_ccaNmf.ts` is red on it with the old `pls-math.ts`.
- `numpyStd` old beside new over generated arrays, every ddof, non-finite entries included: identical.
- PLS and CCA old beside new on ordinary generated tables: answers move at the rounding level only.
