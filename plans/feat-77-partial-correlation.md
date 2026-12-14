# PARTIAL.CORREL and CORREL.CI (#77)

## Goal

- `PARTIAL.CORREL(x, y, covariates, [method])`: the correlation of x and y with the covariates held fixed,
  as pingouin 0.7.0 `partial_corr(data, x, y, covar=[…], method=…)`. method is `"pearson"` (the default) or
  `"spearman"`, any case.
- `CORREL.CI(x, y, [confidence], [alternative])`: the confidence interval of Pearson's r, as scipy 1.18.1
  `stats.pearsonr(x, y, alternative=…).confidence_interval(confidence)` (Fisher's z).

Neither is an Excel function.

## Tables

- PARTIAL.CORREL spills a header `n, r, lower, upper, pval` and one row of values, pingouin's columns
  (`n`, `r`, `CI95`, `p_val`) with the interval split in two.
- CORREL.CI spills lower and upper in a row, as PROPORTION.CI and BOOTSTRAP.CI do.

## Decisions

- **Rows**: x and y are read cell by cell, in reading order; the covariates are a range with one row per
  observation and one column per covariate. A row is kept only when x, y and every covariate are numbers
  in it (a blank, text or logical leaves it out), as CORREL.TEST leaves out a pair and pingouin `dropna`s.
  The first error cell in x, then y, then the covariates is the answer. x and y of different sizes, or
  covariates whose row count is not theirs, are `#N/A`, as CORREL's unequal ranges are. A blank inside a
  calculated array (SORT of a range holding a blank) is 0, as CORREL and CORREL.TEST read it and Excel's array
  calculations make it; only a blank cell of a reference leaves its row out.
- **r**: the correlation of x's and y's residuals from the least-squares fit on an intercept and the
  covariates, taken as x and y projected (twice) off an orthonormal basis of the design's range. This is the partial correlation pingouin
  reads off the inverse covariance matrix; the residual form needs no inverse, so collinear covariates
  answer what pingouin's pseudo-inverse answers (its rank-deficiency warning is not repeated). Covariates
  collinear only to within rounding count as collinear too: the basis keeps the left singular vectors whose
  singular value exceeds numpy matrix_rank's cut-off (σmax·rows·ε), from the Jacobi sweeps MSVD uses but without
  completing vectors for the dropped values, so a long range with collinear covariates costs no square of its rows.
  Exact arithmetic would read the rounding as a new direction instead. Projecting, rather than subtracting a fit,
  keeps a residual far smaller than near-collinear covariates' coefficients, which would round it away.
  Every column is first centred on its midpoint, so a covariate far from 0 is not cut as a multiple of the
  intercept (pingouin standardises first for the same reason), then shifted by a power of two to unit scale, and
  the basis and the projection both work on those columns; r does not change with a column's scale, so nothing
  is shifted back.
- **Singular joint data**: where y is x plus a covariate (or the like), the residuals are equal and r is 1;
  pingouin's pseudo-inverse of the singular joint covariance answers something else there.
  Spearman takes the residuals of the average ranks, as pingouin ranks before it standardises.
- **k**: the covariate columns, all of them, also when collinear, as pingouin counts them.
- **p**: two-sided, I_{1−r²}((n − k − 2)/2, ½), `correlationTail` at n − k pairs. pingouin answers 0
  whenever r² is `isclose` to 1; the engine answers the tail itself there.
- **Interval**: Fisher's z, tanh(atanh(r) ± z/√(m − 3)), the two-sided z taken at (1 − confidence)/2, which is exact
  where scipy's 0.5 + confidence/2 rounds (to 1, at the largest confidence below 1), and the one-sided z at
  confidence itself, where 1 − confidence would round to 1 for a tiny confidence, with m = n − k for PARTIAL.CORREL (as pingouin's
  `compute_esci(nx=n − k)`) and m = n for CORREL.CI; m ≤ 3 is (−1, 1), as scipy answers.
  PARTIAL.CORREL's interval is two-sided at pingouin's fixed level; for Spearman it is left blank, as the issue asks, until a
  reference is named for it. pingouin rounds its interval for display; the engine does not.
- **CORREL.CI options**: scipy's default confidence when left out, strictly between 0 and 1, else `#NUM!`; alternative
  `"two-sided"` (the default), `"less"` (lower −1) or `"greater"` (upper 1), any case, else `#VALUE!`.
  r is CORREL's.
- **Errors**: n − k − 2 ≤ 0 is `#DIV/0!`; so is a column of x, y or a covariate with fewer than two
  distinct values among the kept rows (pingouin answers NaN), and x or y within the covariates' span: one that
  leaves nothing beyond rows·ε of its norm when projected off that basis, so that what a residual would hold is rounding alone (a covariate that is x
  or y, where pingouin raises, or an exact combination whose coefficients are not doubles). Projecting, rather than
  comparing the rank with and without x, keeps a genuine residual beside near-collinear covariates, whose retained
  direction can drop under the cut-off once x is appended. A bad method is `#VALUE!`, after the ranges are read. x, y and the covariates are read in turn, each only when
  the ones before hold no error, so a later failing calculation cannot answer for an earlier error.

## Files

- `src/engine/functions/fisher-interval-math.ts`: the Fisher interval.
- `src/engine/functions/partial-correlation-math.ts`: the residuals, r, p and the table.
- `src/engine/functions/range-basis-math.ts`: the range basis and the projection off it; `tallRangeVectors` in
  `svd-math.ts` gives the kept left singular vectors from the existing sweeps (no existing path changes).
- `src/engine/functions/partial-correlation.ts`: the readers and both registrations.
- `tests/tools/generate_partial_correlation_reference.py` writes
  `tests/engine/fixtures/partial-correlation-reference.json`: r and p from exact rational arithmetic, the
  interval at that r in high precision, each checked against pingouin and scipy.
- `tests/engine/test_partialCorrelation.ts`: the fixture through the rule and the sheet, the argument and
  error rules both ways, and seeded properties (rerun with `PARTIAL_SEED=<seed>`).
- docs/functions.md and the registry descriptions.
