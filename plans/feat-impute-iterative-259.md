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
  the fit at the last α and λ. Means are summed with compensation (Neumaier), as numpy's pairwise mean keeps a
  spread far below an offset; the intercept reuses `atDataScale` from RIDGE's module. The SVD runs in a new `"pair"`
  rotation mode of `svd-math.ts`, stated as what it permits: a pair is rotated exactly when |γ| passes n·ε times the
  two columns' lengths (the rounding of its dot product), with no floor from the other columns, and neither column
  has only subnormal entries (too few digits to settle). Lengths are cached per column, refreshed when it rotates, and
  taken without underflow; when either squared length is near the subnormals the three products are taken on the
  pair shifted together by its own power of two (exact, no copies); where θ = (β − α)/2γ could overflow the tangent
  is taken as γ/(β − α), so a short column beside a long one still turns.
  The default mode, and `jacobiSweeps.ts` without a `mayRun`, are unchanged (old and new run side by side over
  generated matrices for the SVD and the eigen decomposition, identical).
- `iterative-impute-math.ts` (new): mean start; columns with a missing cell ordered by missing count, ties by
  column (a stable argsort); Gauss–Seidel rounds, only the latest table held; a round that changes nothing ends
  them (every later round would repeat it); otherwise stop when numpy's matrix ∞-norm of the change (largest row sum)
  is below tol × the largest known magnitude, or after 10 rounds. Columns with no known value are dropped while
  fitting and given back blank; a table with at most one column that has a value is filled by the mean, as
  scikit-learn returns its first fill there. A complete column is not refitted: its fit changes nothing.
- `impute-math.ts`: "iterative" joins the methods; text or a logical among known values is `#VALUE!`; a work
  budget, as knn has a bound: each fit pays for its preparation, each SVD sweep and each α/λ update before it runs
  (`mayRun` / `mayUpdate`), so no fit overdraws it, and the call is `#NUM!` when it runs out. Before any fit the
  call is refused where the first round's least work (one preparation, sweep and update per imputed column, over the
  columns that have a value) already passes it. The unit weights were set from timings on narrow, dense and wide
  tables. A table with no missing cell is answered as it is, before any work.

## Parity contract

`tests/tools/generate_impute_iterative_reference.py` runs scikit-learn and writes the fixture. A fill must come within
1e-8 × the table's largest known magnitude (no floor; an all-zero table must fill exactly 0): a fill is a regression
on the table's values, so its rounding scales with them, and the engine's Jacobi SVD rounds apart from LAPACK's, the
rounds carrying that on. A BayesianRidge coefficient in the fixture's fits must come within 1e-12 of the largest coefficient, the intercept
within 1e-12 of |intercept| + largest coefficient × largest |x|, the terms it is formed from. That bound is for those fits only: a fit inside a table the screen sets aside (a
target whose fill moves when only the target is nudged) can differ by far more, as scikit-learn's own answer does.

The contract covers the tables the generator keeps. It skips a table where either tol, moved slightly, changes
scikit-learn's answer (rounding could flip a stop and move the fills by a whole round), and a table where a
rounding-sized change to the known values moves scikit-learn's fills by more than 1e-9 × the largest known magnitude
in any of several sign patterns (along rows, down columns, and for each column with a missing cell by row among
the rows it is known in, so a fit's training rows see both signs, and that column alone the same way, so a target
moves without its predictors),
whether the change is to each value in proportion or to every cell at its column's
largest magnitude (near-collinear columns, where the fills are LAPACK's rounding; a spread far below a column's mean;
nearly orthogonal predictors of very different sizes, whose tiny overlap decides the fill). The screen is empirical,
directions of change, not a bound on conditioning. Small predictors beside columns of 1e18 and 1e100 fail the
column-scale probe only, and are kept in the fixture: the engine matches scikit-learn there too. Tables found in
review are kept under `unstable`, each checked to be caught by the screen: for the collinear ones the engine is only
required to answer finite fills (an exactly collinear pair is split evenly), as for the "outside" ones (a tiny
overlap of nearly orthogonal columns, or a mean rounded where the target is known on alternate rows); the offset one is fixed by its inputs,
and the engine is held to it though it lies outside the contract. Besides the probes, a rule sets aside any table with
a column whose known values spread, though not constant, over less than 1e-6 of their magnitude, over the whole
table or over the rows a fit trains on (where a column with a missing cell is known): there the fills
follow how the mean was summed, and the probes kept finding new escapes of that one family.

## Edge cases covered

No blanks; a fully blank column; one column; one column with a value beside a blank one; a constant column; blanks in
every column; all known values zero (the threshold is 0, so scikit-learn runs all 10 rounds; the engine stops after the first
round, which changes nothing, and the fills are exactly 0 either way); the
same table scaled to 1e-150 and 1e150; tables that run out of rounds (marked `ran_out`, read from `n_iter_` of a run
allowed an 11th round); near-collinear and exactly collinear columns; a spread far below its mean; small predictors beside columns of 1e18
and 1e100, a small correlated part beside a large one, a small pair beside 1e140 at two sizes, and a sparse 0/1 table whose fit leaves a single subnormal, and a 0/1 table with dependent columns (zero and signed
targets); a wide table with no missing cell; empty columns beside a
single valued one; text (`#VALUE!`, where scikit-learn
raises); a header row; an error in the data; `#N/A` as missing; the work budget at its exact amount for a table and
one unit below (a one-predictor table and a several-sweep one, each with and without empty columns), refusal
before any fit, a zero table fitted once per column, and the default bound.

## Verification

- The fixture and a wider run of the generator with another seed and more tables, compared with the engine.
- Mutations of the round count, the order, the norm, the tolerance, the priors, the update limit and λ's start
  each turn the fixture tests red; so does lifting the default work bound, and the exact-budget test pins each charge.
