# fix: the robust Wald F past the exact Wald budget from the score sums (part of #643)

## Problem

Past `isWaldAffordable`, `exactWaldF` answered only a singular block (#700's span rank); a full-rank block fell back to
the doubles' inversion of the rounded covariance. Codex's fixture on #643 (100 rows, 12 regressors, given residuals,
one residual e among 1s, exact F = 4/(k·e²)) answers a value far from that at e = 3·2⁻²⁸, and `#NUM!` at e = 2⁻⁶⁰. The adjugate route is costly because it works on adj(G)·S, rows as wide as det(G).

## Approach (Codex's design on #643, PR 1 of 2)

- `exact-wald-bordered-math.ts` (pure): with S the score rows' sums in the design's whole-number coordinates, row
    weights a, G the design's Gram matrix, M = Σ aᵢ·Sᵢ·Sᵢᵀ, T the tested and U the other coordinates of G (two-way
    indicators included), vᵀ((G⁻¹MG⁻¹)_TT)⁻¹v = rᵀK⁻¹r with K = [[M, G_{:,U}], [G_{U,:}, 0]], r = [G_{:,T}v; 0]. One
    fraction-free elimination of K bordered by r, pivoting within K, gives det(K) and the bordered determinant with the
    same sign; the form is minus their quotient. No pivot within K: the tested block is singular (`#NUM!`).
- `isBorderedAffordable`: forming M and r, and the elimination of size 2k − t + 1 (`eliminationCost`, shared with the
  rank check), against `EXACT_WORK_BUDGET`.
- `exactWaldF`: the adjugate route first, unchanged where affordable; else the bordered route; else #700's span; else
  null (the doubles). `ExactWald` carries `sums` (the rows, their denominator q and G), set by the HC and the
  cluster/HAC covariances. F = q²·2^(2m − w)·Q / (B²·c·t), the same quotient the adjugate route rounds (`waldQuotient`).

## Left for PR 2

Fits past the exact scores' own budget (Codex's pooled `PANELOLS` at k = 19, 20, 24, 25) have no exact inputs, so their
F is still the doubles'. PR 2 adds Wald-only exact inputs and answers `#NUM!` where no exact route is affordable.

## Verification

- Old against new (`waldF` from main beside this branch's) over generated HC0–HC3, cluster and HAC fits: every answer
  where main's exact route was affordable is identical; the rest changed only where main's exact Wald F was null.
- `tests/engine/test_exactWaldBordered.ts`: exact agreement with the adjugate route by cross-multiplication on
  generated designs (hidden coordinates, weights, every first coordinate), singular and regular both reached; a zero
  diagonal that needs a row swap, v = 0, singular blocks; the budget; Codex's fixture at all three e.
- `tests/engine/test_exactWaldRank.ts`: the full-rank past-budget case now answers the exact F, and the doubles' F only
  without the sums.
