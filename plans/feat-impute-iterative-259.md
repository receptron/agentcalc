# feat: IMPUTE method "iterative" (#259)

`IMPUTE(data, "iterative")` fills each column's blanks by regressing it on the other columns, round by round, as
scikit-learn 1.10.0's `IterativeImputer()` at its defaults: `BayesianRidge()`, `max_iter=10`, `tol=1e-3`,
`initial_strategy="mean"`, `imputation_order="ascending"`, `sample_posterior=False`.

## Argument surface

No new arguments. The signature stays `IMPUTE(data, [method], [k], [has_header])`: the only free slot is k, and
reading it as max_iter for one method would make the same position mean two things. k is not used by "iterative"
but is still checked, as it is for mean and median. Other settings can be added later without a breaking change.

## The rule

- `bayesian-ridge-math.ts` (new; the engine had no BayesianRidge): scikit-learn's fit, worked through the thin
  SVD of the centred x (the engine's one-sided Jacobi `tallKeptSvd`, of x when it is tall and of xᵀ when it is wide,
  keeping only the nonzero singular values so no null vector is completed), in scikit-learn's two algebraic branches
  for each shape (the same algebra, not the same floating-point operations), MacKay's α/λ updates from
  α = 1/(var y + ε), λ = 1, stopping when the coefficients move by less than tol in total or after 300 updates, then
  the fit at the last α and λ. Means are exact (`exactMean`), as numpy's pairwise mean keeps a spread far below an
  offset; the intercept reuses `atDataScale` from RIDGE's module. The SVD runs in a new `"pair"` rotation mode of
  `svd-math.ts`: a pair is rotated unless the smaller column is within the rounding of the largest column either was
  formed from, so small columns beside very large ones are still made orthogonal, and residue left by a cancellation
  does not cycle. The default mode is unchanged (old and new run side by side over generated matrices, identical).
- `iterative-impute-math.ts` (new): mean start; columns with a missing cell ordered by missing count, ties by
  column (a stable argsort); Gauss–Seidel rounds; stop when numpy's matrix ∞-norm of the change (largest row sum)
  is below tol × the largest known magnitude, or after 10 rounds. Columns with no known value are dropped while
  fitting and given back blank; a table with at most one column that has a value is filled by the mean, as
  scikit-learn returns its first fill there. A complete column is not refitted: its fit changes nothing.
- `impute-math.ts`: "iterative" joins the methods; text or a logical among known values is `#VALUE!`; a work
  bound, as knn has one: each fit's SVD sweeps (rows × columns² each) and α/λ updates (rows × columns each) are
  charged as they run, and past the bound the call is `#NUM!`; it is refused before any fit where the first round's
  least work (one sweep and one update per imputed column) already passes it. A table with no missing cell is
  answered as it is, before any work.

## Parity contract

`tests/tools/generate_impute_iterative_reference.py` runs scikit-learn and writes the fixture. A fill must come within
1e-8 × the table's largest known magnitude (no floor; an all-zero table must fill exactly 0): a fill is a regression
on the table's values, so its rounding scales with them, and the engine's Jacobi SVD rounds apart from LAPACK's, the
rounds carrying that on. A BayesianRidge coefficient must come within 1e-12 of the largest coefficient, the intercept
within 1e-12 of |intercept| + largest coefficient × largest |x|, the terms it is formed from.

The contract covers the tables the generator keeps. It skips a table where either tol, moved slightly, changes
scikit-learn's answer (rounding could flip a stop and move the fills by a whole round), and a table where a
rounding-sized change to the known values moves scikit-learn's fills by more than 1e-9 × the largest known magnitude
in either of two sign patterns (near-collinear columns, where the fills are LAPACK's rounding, or a spread far below
a column's mean). The screen is empirical, two directions of change, not a bound on conditioning. Tables found in
review are kept under `unstable`, each checked to be caught by the screen: for the collinear ones the engine is only
required to answer finite fills (an exactly collinear pair is split evenly); the offset one is fixed by its inputs,
and the engine must match it within the contract.

## Edge cases covered

No blanks; a fully blank column; one column; one column with a value beside a blank one; a constant column; blanks in
every column; all known values zero (the threshold is 0, so all 10 rounds run, and the fills are exactly 0); the
same table scaled to 1e-150 and 1e150; tables that run out of rounds (marked `ran_out`, read from `n_iter_` of a run
allowed an 11th round); near-collinear and exactly collinear columns; a spread far below its mean; predictors of 1 beside columns of 1e18; a
wide table with no missing cell; text (`#VALUE!`, where scikit-learn
raises); a header row; an error in the data; `#N/A` as missing; the work bound, injected and at its default.

## Verification

- The fixture and a wider run of the generator with another seed and more tables, compared with the engine.
- Mutations of the round count, the order, the norm, the tolerance, the priors, the update limit and λ's start
  each turn the fixture tests red; so does lifting the default work bound.
