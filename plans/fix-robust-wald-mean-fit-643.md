# fix: prove the pooled family's robust Wald singular past the exact scores' budget (part of #643)

## Problem

Past the exact scores' work budget a robust covariance has no exact inputs, so the Wald F inverts the covariance formed
in doubles. Codex's pooled `PANELOLS` on #643 (100 rows; k − 2 design rows repeated with ys 0 and 2, the rest 1)
is singular at every k, and from k = 19 its F is a huge positive or negative number.

## Approach (Codex's PR 2 recommendation on #643, after measuring the alternatives)

- `mean-fit-rank-math.ts` (pure): where a kept column is constant and every kept column is exactly orthogonal to
  y − ȳ (BigInt sums over the columns read exactly), y's mean is the least-squares fit, the residuals are y − ȳ, and
  every score is a multiple of a design row whose y is not ȳ. The count of those distinct rows bounds the
  covariance's rank. Only an unweighted refit is read (`sourceRankBound`); a weighted fit, effects taken out, IV and
  given residuals are left out. The check has its own work budget.
- `WaldCovariance.robust` marks a robust producer's covariance, with the bound (Infinity where none is shown). The
  HC and the cluster/HAC producers set it on their doubles-only result and on the exact one.
- `waldF`: after the exact routes decline, a tested block wider than the bound is `#NUM!`; a robust F from the doubles
  that is negative or not finite is `#NUM!` (0 stays 0). Covariances without the mark (unadjusted) are unchanged.

## Not done, and why

- `#NUM!` whenever no exact route succeeds: measured on seeded full-precision fits, ordinary fits with 20 or more
  regressors would lose their F (no exact inputs, or past the exact Wald budgets).
- A floating-point Cholesky guard: it rejects positive definite blocks whose F is right (Codex's 2×2 counterexample is
  a test here) and misses the pooled k = 19.
- Certified evaluation past every budget stays open on #643.

## Verification

- Old (main) against new over generated HC0/HC1/HC3, cluster, HAC and pooled-panel fits, mean fits and ordinary ones:
  every covariance identical; every changed F is `#NUM!` where the new bound proves the block singular or the old F
  was negative or not finite. `node`-level harness, not committed.
- `tests/engine/test_meanFitRank.ts`: the bound against `exactRank` of the active rows and against the exact route's
  singularity on generated mean fits; the pooled family through `PANELOLS` (robust `#NUM!`, unadjusted numbers) and
  through HC and HAC directly; ordinary wide fits keep a positive F; the guard keeps a near-singular positive
  definite block's F and 0, and leaves an unmarked covariance alone. Each guard was removed in turn and a test failed.
