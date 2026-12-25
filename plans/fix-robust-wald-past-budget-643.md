# fix: a singular robust Wald block past the exact Wald budget (#643)

## Problem

Past the exact Wald F's work budget, `waldF` inverts the doubles' covariance. A tested block the scores make singular
then answers a huge or negative F instead of `#NUM!` (given residuals with ten or more regressors and only a few
nonzero residuals; pooled `PANELOLS` whose repeated rows carry residuals that cancel).

## Approach (settled with Codex on #643)

- With S the score rows in the design's coordinates (positive weights), G the design's whole-number Gram matrix and U
  the untested coordinates, the tested block is singular exactly when the rows of S and G's rows U together have rank
  below G's size. The observation rows are as narrow as the design's; cluster sums are sums of weighted design rows times residual
  numerators; the score numerators adj(G)·S multiply in the adjugate besides.
- The span rows: each weighted design row whose exact factor is not 0 (HC types and HAC, whose runs recover the rows);
  each cluster's exact sum for `"cluster"`.
- A fraction-free rank with row swaps, under its own work estimate against the same budget. Past the exact Wald
  budget: singular → `#NUM!`; full rank or past this budget too → the doubles' F, as before.
- `ExactDesign` keeps G; `ExactWald` carries the span as a function, so its rows are formed only past the budget.

## Left open (on #643)

- A full-rank block past the budget keeps the doubles' F (a cheaper exact evaluator, the bordered system
        [[M, G_U], [G_Uᵀ, 0]], could extend that).
- Fits past the exact scores' own budget have no exact scores at all.

## Tests

`tests/engine/test_exactWaldRank.ts`: the issue's given-residual case HC0–HC3, the pooled `PANELOLS` case, a full-rank
block past the budget keeping the doubles' F, and generated HC, cluster and HAC fits on which the span's singularity
equals the exact route's for every first tested coordinate.
