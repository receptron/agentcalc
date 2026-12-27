# fix: retry tiny no-constant Poisson fits from zero when the positive rows identify the model (part of #720)

## Problem

A Poisson log fit without a constant (`POISSON.REG`, or `GLM(…,"poisson","log",FALSE)`) over counts far below 1
can answer `#NUM!` where a finite maximum exists, and whether it answers depends on the units of x. #720's two
tables fit at only some of 1, 1e−12, 1e12, 3, 0.001, 1e150 and 1e−150. Their information at the maximum is well
conditioned: the usual start's first steps are what fail.

## Change

This is the first, bounded part of #720, scoped with Codex in a consult on the issue.

- The fit from the usual start is unchanged and tried first, so every answer it gives stays bit for bit.
- Only where that whole fit (IRLS, polishing, covariance) is `#NUM!`, a count fit that `zeroRetryEligible` accepts
  is retried by IRLS from coefficients of 0, with the same iteration allowance, settling test and finalization.
  Where the retry fails too, the first error is answered.
- `zeroRetryEligible` (`glm-zero-retry-math.ts`, pure) accepts two columns without a constant column, every
  count lost beside 1 (1 + y = 1) and either 0 or a normal double, and the positive counts' rows spanning both
  columns. A recession direction must annihilate every positive count's row, so where those rows span the columns
  none exists and a finite maximum does. The span is read from an exact two-row cross product in BigInt. Review 1
  found that subnormal counts settle off the maximum, since a mean's rounding there is as large as the count.
- A retried fit is answered only where `inflationBound`, an upper bound on the coefficients' variance inflation
  ac/(ac − b²) at weights e^η less every rounding its entries and determinant carry, is below LOGIT's limit. Review 1
  found a fit within rounding of that limit answered in some units of x only. Review 2 found the information underflowing beside a
  row with no predictor: the weights are now taken from the rows with a predictor and the entries scaled by a power
  of two before their product.
- A retried fit is answered only where every row with a predictor has a mean among the normal doubles. Below them a
  mean is off by as much as the least subnormal, which can settle the fit off its maximum by any share of a
  coefficient. Reviews 2 to 5 found four ways a bound on that shift fell short. Per the third-finding rule the bound
  is dropped for this veto. #720's second table is the cost: its maximum has an underflowed mean, so it is left, with
  smaller weights generally, to a later part.
- Not attempted: a verdict at LOGIT's inflation limit that is the same in every unit of x. Rescaling x rounds the
  inputs, which moves an inflation near the limit by more than any fixed margin, so every cutoff flips for some table
  built at its edge. Main's own first fit flips there too, for ordinary counts with the usual start (#545 tracks fits
  that change with a covariate's units). The margin keeps the retry no closer to the limit than main's own check.
- The log-likelihood of counts far below 1 is 0 on main already (#882); the retried fits inherit it.
- Left for later parts of #720: the second table and other fits with a mean below the normal doubles, more columns, counts not lost beside 1, a solve that keeps small weights' digits,
  and the round-16 example whose small-weight information common scaling loses.

## Tests

`tests/tools/generate_poisson_tiny_counts_reference.py` solves the tables' score equations at 400 bits from
coefficients of 0, with Newton steps halved on the log-likelihood, and inverts the Fisher information there.
`test_poissonTinyCounts.ts` compares both functions at every unit against it, keeps `#NUM!` for parallel positive
rows and for a combination of x that separates the zero counts, and covers the eligibility rule and the exact cross
product directly. The #668 seeded harness compares main and this branch over generated tables.
