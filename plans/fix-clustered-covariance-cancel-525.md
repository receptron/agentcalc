# fix: sum a sandwich covariance's scores in the coefficients' coordinates (#525)

## Problem

`scoreCovariance` (clustered and HAC: PANELOLS, IV2SLS, DID, OLS's HAC and clustered options) and `robustCovariance`
(HC0-HC3) formed the middle matrix in the orthogonal basis's coordinates and then applied A = R⁻¹ on both sides.
Each variance was then a signed sum over the middle matrix's entries, so a small variance beside larger terms that
cancel was lost: DID's constant in the issue's design had standard error 0 and `#NUM!` t and p.

## Change

`score-rows-math.ts` builds the middle of every sandwich as a Gram matrix of rows in the coefficients' coordinates.

- `basisRows`: each observation's basisⱼᵢ · factorᵢ, held exactly as its rounded product and that product's error.
  Nothing is divided by D yet. The factor is the residual for the score rules.
- Cluster (`groupRows`) sums those rows within each group, and HAC (`windowRows`) sums them over every run of up to
  L + 1 neighbours, the ends' shorter runs included. Each coordinate is an exact sum kept as partials, and a run is
  the previous run with its next row added and its first taken away, exactly. A pair l apart shares L + 1 − l runs,
  so the runs' outer products over L + 1 are the Bartlett kernel's lag products. A group whose scores cancel exactly
  is a zero row, as it was on main.
- `coefficientRows` takes each row into the coefficients' coordinates with the weights R⁻¹ⱼ / Dⱼ, in one
  compensated dot product over the partials.
- HC (`influenceRows`): each observation's influence Σⱼ R⁻¹ⱼ basisⱼᵢ / Dⱼ, which is 0 where it lies within the
  rounding its terms' sizes allow. Otherwise a design's exactly zero influence, squared beside a large residual,
  would be read as a variance.
- `weightedGram` sums ωᵢ uᵢuᵢᵀ in doubles where no term can overflow. Elsewhere `wide-sum-math.ts` carries the
  exponent apart, so a middle near the largest double does not overflow on the way and a small cross term beside it
  is kept.
- `waldF` refuses a tested block that is singular to rounding (`isSingularToRounding`): a pivot no larger than the
  rounding of its variance. Without that check, a rank-one cluster covariance's rounded Gram matrix could pass the
  inverse's exact-zero pivot test.

## Scope

Every sandwich built on LINEST's orthogonalisation goes through these two functions. The unadjusted covariance
(R⁻¹D⁻¹R⁻ᵀ) is already a sum of positive terms. GARCH's sandwich (`sandwich-covariance-math.ts`) is a
finite-difference Hessian and score covariance, a different computation, and is left as it is.

## Verification

- Old and new were compared with exact rational sandwiches over generated designs. For HC0, HC1, cluster and HAC,
  the new worst relative error is far below the old one. HC2 and HC3 are bounded by the leverages' own rounding in
  both.
- A differential against main's `scoreCovariance` over generated designs agrees to rounding, and so does the HC
  path against the exact reference.
- `tests/tools/generate_covariance_cancellation_reference.py` writes exact diagonals for cell-dummy designs with
  tiny and large residuals in two or three clusters, the issue's case first. `tests/engine/test_covarianceCancellation.ts`
  checks HC0-HC3, cluster and HAC against them, and DID's clustered constant against √1.75·e. Main's code fails
  all three tests.
- The same suite keeps what held on main. A cluster whose scores cancel exactly, at any x offset or at a constant
  x, has error 0. HC's constant that is a mean of identical outcomes has error 0. A clustered Wald test whose group
  scores have rank 1 is `#NUM!` at several x ranges. HAC scores near the largest double give a finite middle, and a
  small cross term beside them survives.
- `tests/engine/test_scoreRows.ts` checks the run sums against direct sums over generated rows, the exact zero of a
  cancelling group, the Gram matrix's plain and carried paths, and the rounding test on singular and regular blocks.
- On large HAC inputs with few lags the exact sums cost a small constant factor over main. With many lags the
  rolling runs are cheaper than main's lag products.
