# fix: a binomial or Poisson identity GLM without a constant starts inside the range in any units (#631)

## Problem

IRLS's first step from the family's starting means can put a mean exactly on the edge of the range; for a binomial
identity fit without a constant, #631's rows give (0, 1/3) exactly in real arithmetic, which puts a mean on 0. With a
constant column that step is halved back toward the constant-only fit, which is inside the range; without one there
was nothing to halve toward, so only a rounding error in the right direction let the fit start, and the answer was
`#NUM!` or a fit depending on the units of x.

## Fix

`glm-math.ts`: without a constant column, `projectedStart` gives the point to halve toward: the columns' weighted
least-squares fit to the constant predictor at the average, link(ȳ), which scales with each column's units. It is taken
only where both hold:

- the log-likelihood is concave in the coefficients (`GlmModel.concave`, set for the binomial and Poisson identity
  fits), so any start inside the range reaches the one maximum. Elsewhere IRLS from such a start can settle on a
  local optimum below the best (Codex's negative binomial and gamma identity and Gaussian inverse cases), so those
  stay `#NUM!` as on main;
- every mean is inside the range by more than √ε of the largest row's terms. A projected start that is on the edge in
  real arithmetic lands inside or outside by rounding, which depends on the units; within the margin it is not taken.

## Verification

- `test_glmUnits.ts`: #631's rows fit their maximum (1/(8s), 1/4) at every edge scale and more (red on main). Rows
  whose projected start is on the edge give `#NUM!` at every unit main does. Codex's three non-concave fits stay
  `#NUM!`.
- Mutations that each go red: the projected start dropped; the concavity condition dropped; the margin set to 0.

## Not in scope

- A start on the edge in real arithmetic: main's own path fits such rows at some units and not others (#681).
