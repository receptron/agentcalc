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
  SVD of the centred x (the engine's one-sided Jacobi `singularValueDecomposition`), MacKay's α/λ updates from
  α = 1/(var y + ε), λ = 1, stopping when the coefficients move by less than tol in total or after 300 updates, then
  the fit at the last α and λ. Centring and the intercept reuse `centred` / `atDataScale` from RIDGE's module.
- `iterative-impute-math.ts` (new): mean start; columns with a missing cell ordered by missing count, ties by
  column (a stable argsort); Gauss–Seidel rounds; stop when numpy's matrix ∞-norm of the change (largest row sum)
  is below tol × the largest known magnitude, or after 10 rounds. Columns with no known value are dropped while
  fitting and given back blank; a table with at most one column that has a value is filled by the mean, as
  scikit-learn returns its first fill there. A complete column is not refitted: its fit changes nothing.
- `impute-math.ts`: "iterative" joins the methods; text or a logical among known values is `#VALUE!`; a work
  bound (rounds × imputed columns × rows × columns × (columns + BayesianRidge's update limit)) past which the call
  is `#NUM!`, as knn has one.

## Parity contract

`tests/tools/generate_impute_iterative_reference.py` runs scikit-learn and writes the fixture. A fill must come within
1e-8 × the table's largest known magnitude: a fill is a regression on the table's values, so its rounding scales with
them, and the engine's Jacobi SVD rounds apart from LAPACK's, the rounds carrying that on. BayesianRidge's own fits
(tall, square, wide, constant y, constant column, one row) must come within 1e-12 of their largest coefficient.
The generator skips a table where either tol, moved slightly, changes scikit-learn's answer: there rounding could flip
a stop and move the fills by a whole round.

## Edge cases covered

No blanks; a fully blank column; one column; one column with a value beside a blank one; a constant column; blanks in
every column; all known values zero (the threshold is 0, so all 10 rounds run); tables that run out of rounds
(marked `converged: false`, where an 11th round would still move the fills); text (`#VALUE!`, where scikit-learn
raises); a header row; an error in the data; `#N/A` as missing; the work bound.

## Verification

- The fixture and a wider run of the generator with another seed and more tables, compared with the engine.
- Mutations of the round count, the order, the norm, the tolerance, the priors, the update limit and λ's start
  each turn the fixture tests red.
