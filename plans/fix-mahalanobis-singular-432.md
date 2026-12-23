# MAHALANOBIS refuses a covariance singular in exact arithmetic (#432)

## Problem

`inverseCovariance` (distance-metrics-math.ts) refused only an exact 0 pivot, so a covariance singular in exact
arithmetic (`{0,0;1,3;7,21}`, a column three times another) answered numbers when rounding left a tiny pivot, and a
table at least as wide as its rows built its width² covariance before failing.

## Rule

The covariance is singular, `#NUM!`, when the rows are no more than the columns (a sample covariance of n rows has
rank at most n − 1), or when `isSingularSupport` (mcd-precision-math.ts, MCD's rule) finds a column constant to
rounding or columns linearly dependent once each is on its own scale. Both are checked before the covariance is
built. Fewer than two rows stays `#DIV/0!`.

## Proof

An old-vs-new run over generated whole-number tables (1–8 rows, 1–4 columns), each classified by its exact rank
(bigint elimination): every full-rank table answers the same matrix as before; every singular one answers `#NUM!`,
where the old code answered a matrix for some. The generator and the exact-rank property are kept in
`tests/engine/test_mahalanobisSingular.ts`.
