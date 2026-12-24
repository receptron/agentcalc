# Weighted fits' sandwich covariance from exact scores (part of #595)

## Problem

#551 made a robust, clustered or HAC variance a sum of exact scores in the coefficients' coordinates for unweighted
fits. `WLS` kept the doubles' arithmetic: its whitened √w·x and √w·y round before the covariance, so an exact refit of
those doubles is not the weighted fit's, and a small variance beside cancelling terms is lost.

## Approach

- `exact-scores-math.ts`: an `ExactDesign` carries each column's whole numbers times the weights' whole numbers
  (`weighted`; the column's own when unweighted). G = XᵀWX, the refit's moments XᵀWY and each score row Wᵢ·Xᵢ·eᵢ read
  it. The weights' power of two cancels between G⁻¹ and the sums, so the coefficient-coordinate formula is unchanged.
- A `weighted` `ScoreSource` carries the unwhitened design, response and weights; `exactScoreInputs` refits from it.
- `isExactAffordable` counts the weights' bits in G, the refit and the rows; with no weights the estimate is the same
  as before.
- `wls-math.ts` passes the unwhitened data as given, with the powers of two the whitened fit was scaled by; the exact
  read subtracts them from each column's and y's power, so no unwhitened value rounds on the way. The doubles' path,
  the leverages (HC2, HC3) and the Wald F are unchanged.
- `score-rows-math.ts`: the Gram matrix's exact-pieces route has a budget of rows (`PIECES_ROW_BUDGET`). Each entry
  summed from pieces (a coordinate too wide to share a shift, or a shifted sum whose restore underflows) is charged
  its rows, in order; an entry the rest of the budget cannot pay is summed with Dot2's accuracy, the shared shift's: each
  product's two exact parts summed by Sum2 within bands of its binary order, the bands' sums and carries rounded
  once together, so no product leaves the number range and nothing is rounded twice. Every covariance stays the exact scores' Gram matrix: falling back to the
  doubles' basis instead lost variances whose basis scores square below the number range.

## Verification

- The reference generator adds weighted cases, solved in exact rationals with statsmodels' whitened sandwich; the
  WLS formula test is red with the doubles' source.
- Generated property tests: the weighted refit's residuals are orthogonal to every weighted column, unit weights
  equal no weights, and wide weights move a design past the budget.
- A differential of the old and new `exactScoreInputs`, scores and budget over generated unweighted inputs found
  every result identical.

## Left in #595

Designs past the budget (to be documented), `PANELOLS` with effects and `IV2SLS`.
