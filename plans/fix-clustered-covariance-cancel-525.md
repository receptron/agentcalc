# fix: sum a sandwich covariance's scores in the coefficients' coordinates (#525)

## Problem

`scoreCovariance` (clustered and HAC: PANELOLS, IV2SLS, DID, OLS's HAC and clustered options) and `robustCovariance`
(HC0-HC3) formed the middle matrix in the orthogonal basis's coordinates and then applied A = R⁻¹ on both sides.
Each variance was then a signed sum over the middle matrix's entries, so a small variance beside larger terms that
cancel was lost: DID's constant in the issue's design had standard error 0 and `#NUM!` t and p.

## Change

- `coefficientScores` (robust-covariance-math.ts): each observation's basis row over D, times its factor (the
  residual for the score rules, 1 for HC), taken into the coefficients' coordinates by R⁻¹.
- HC: the covariance is Σ ωᵢ uᵢ uᵢᵀ over those rows.
- Cluster and HAC: the same group sums and lag products, formed from the coefficient-coordinate scores. They need no
  congruence afterwards, so a cluster variance is a sum of squares.

## Scope

Every sandwich built on LINEST's orthogonalisation goes through these two functions. The unadjusted covariance
(R⁻¹D⁻¹R⁻ᵀ) is already a sum of positive terms. GARCH's sandwich (`sandwich-covariance-math.ts`) is a
finite-difference Hessian and score covariance, a different computation, and is left as it is.

## Verification

- Old and new were compared with exact rational sandwiches over generated designs. For HC0, HC1, cluster and HAC,
  the new worst relative error is far below the old one. HC2 and HC3 are bounded by the leverages' own rounding in
  both.
- `tests/tools/generate_covariance_cancellation_reference.py` writes exact diagonals for cell-dummy designs with
  tiny and large residuals in two or three clusters, the issue's case first. `tests/engine/test_covarianceCancellation.ts`
  checks HC0-HC3, cluster and HAC against them, and DID's clustered constant against √1.75·e. Main's code fails
  all three tests.
