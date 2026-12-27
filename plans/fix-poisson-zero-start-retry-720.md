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
  count lost beside 1 (1 + y = 1), and the positive counts' rows spanning both columns. A recession direction must
  annihilate every positive count's row, so where those rows span the columns none exists and a finite maximum does.
  The span is read from an exact two-row cross product in BigInt.
- Left for later parts of #720: more columns, counts not lost beside 1, a solve that keeps small weights' digits,
  and the round-16 example whose small-weight information common scaling loses.

## Tests

`tests/tools/generate_poisson_tiny_counts_reference.py` solves both tables' score equations at 400 bits from
coefficients of 0, with Newton steps halved on the log-likelihood, and inverts the Fisher information there.
`test_poissonTinyCounts.ts` compares both functions at every unit against it, keeps `#NUM!` for parallel positive
rows and for a combination of x that separates the zero counts, and covers the eligibility rule and the exact cross
product directly. The #668 seeded harness compares main and this branch over generated tables.
