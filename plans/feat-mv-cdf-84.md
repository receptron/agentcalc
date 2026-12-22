# feat: cumulative MVNORM.DIST and MVT.DIST (#84)

## Scope

- `MVNORM.DIST(x, mean, cov, [cumulative])` and `MVT.DIST(x, location, shape, df, [cumulative])`: cumulative TRUE
  answers P(X ≤ x) at each row of x, a column, as scipy's `multivariate_normal.cdf` and `multivariate_t.cdf`.
  FALSE or left out keeps the density.
- The flag is read after the matrices' error cells (and after df), as other distribution flags are read
  (`booleanArg`): it is coerced as Excel coerces a flag, and an error from that coercion is the answer.
- Out of scope: a lower limit (scipy's `lower_limit`), other regions, and accuracy past the stated tolerance.

## Integrator per dimension

- One variable: Φ, or the t's distribution function, at the standardised bound.
- Two variables, normal: Genz's BVNU (Drezner–Wesolowsky with Gauss–Legendre rules of 6/12/20 points; an
  expansion near |r| = 1).
- Two variables, t with a whole ν up to a series cap: Genz's BVTL (Dunnett & Sobel's finite series); any other ν:
  adaptive Gauss–Kronrod quadrature of Y's conditional t chance over X's probability scale.
- Three or more variables: Genz's separation of
  variables, variables ordered by Genz and Bretz's rule, integrated over a rank-one Richtmyer lattice under a
  fixed set of shifts (deterministic quasi-Monte Carlo). The t uses Genz and Bretz's sequential form: each
  conditional variable is a t with one more degree of freedom, so there is no extra χ dimension.
- The integrand's quantiles are fast forms (Acklam + one Halley step; Hill's algorithm 396 + Newton steps on the
  log of the t's distribution function; closed forms for ν of 1 and 2), not the exact-rounding inverses.

## Dimension cap and tolerance

- At most `CDF_DIMENSION_CAP` variables; past it `#NUM!`.
- The lattice doubles its points until three standard errors across its shifts are at most `LATTICE_TOLERANCE`
  or its point budget (shrinking with the number of variables, so a point's cost is bounded) is spent, and answers
  its mean either way. The shifts are fixed uniform draws from a seeded stream, as randomised QMC's error estimate
  assumes independent uniform shifts; a structured set of shifts carries no such guarantee.
- Stated accuracy for three or more variables: within the docs' tolerance of scipy's answer over the reference cases;
  the estimate target sits below it so that three standard errors leave room.
- Docs state the cap and the tolerance from the constants.

## Errors

- The covariance (shape) is refused exactly as the density refuses it (`definite`): not symmetric `#VALUE!`, not
  positive definite or singular to scipy's tolerance `#NUM!`. df at or below 0 `#NUM!`.
- Shapes as the density: `densityPoints`.

## Tests

- Unit: bivariate normal and t against independent identities (r = 0 products, symmetry, the univariate margin
  as a bound tends to +∞, the closed form at x = y = 0: ¼ + asin(r)/2π, which holds for the t as well); the
  quantiles against the exact `normalQuantile` / `studentQuantile`; the lattice on an integrand with a known mean;
  refusals (not positive definite, not symmetric, df ≤ 0, past the cap).
- Reference: `tests/tools/generate_multivariate_cdf_reference.py` (mpmath quadrature for one and two variables,
  scipy's `_qmvn` / `_qmvt` with recorded error estimates for more), compared within the stated tolerance.
- Formula: worked examples through the sheet, the flag's reading, error order.
