# MAHALANOBIS refuses a covariance singular in exact arithmetic (#432)

## Problem

`inverseCovariance` (distance-metrics-math.ts) refused only an exact 0 pivot, so a covariance singular in exact
arithmetic (`{0,0;1,3;7,21}`, a column three times another) answered numbers when rounding left a tiny pivot, and a
table at least as wide as its rows built its width² covariance before failing.

## Rule

Fewer than two rows stays `#DIV/0!`. Otherwise the covariance is singular, `#NUM!`, by a numerical rank, not an exact
one: the rows are no more than the columns (a sample covariance of n rows has rank at most n − 1), checked before an
entry is read; or `isSingularSupport` (mcd-precision-math.ts, MCD's rule) finds a column whose population standard deviation is within a few
units in its last place, or a correlation eigenvalue at or below the column count times epsilon times the largest. Both
run before the covariance is built. Data differing only past that precision can be refused too.

A column mixing entries outside 2^±480 with ordinary ones loses `compensatedDot`'s compensation and can pass the rank
test though exactly singular; that is the shared helper's defect, tracked in #482.

## Proof

A one-off old-vs-new run (not kept) over generated whole-number tables, each classified by its exact rank (bigint
elimination): every full-rank table answered the same matrix as before; every singular one `#NUM!`, where the old code
answered a matrix for some. It covers whole numbers only, not real-valued near-dependence.

What is kept, in `tests/engine/test_mahalanobisSingular.ts`: generated whole-number tables against their exact rank,
with each inverse checked against the sample covariance (their product is the identity); the width check without
reading an entry; the constant-to-rounding boundary on both sides; and columns on very different scales.
