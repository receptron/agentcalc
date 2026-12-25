# fix: a binomial or Poisson identity GLM without a constant gets an interior start (#631)

## Problem

IRLS's first step from the family's starting means can put a mean exactly on the edge of the range; for a binomial
identity fit without a constant, #631's rows give (0, 1/3) exactly in real arithmetic, which puts a mean on 0. With a
constant column that step is halved back toward the constant-only fit, which is inside the range; without one there
was nothing to halve toward, so only a rounding error in the right direction let the fit start, and the answer was
`#NUM!` or a fit depending on the units of x.

## Fix

`glm-math.ts`: `startAnchor` gives the point the first step is halved toward and which points on the way count as
inside.

- With a constant column: the constant-only fit, and any point whose means are valid, as before.
- Without one, and only for a concave log-likelihood (`GlmModel.concave`, set for the binomial and Poisson identity
  fits, where an interior stationary point is the maximum): the columns' weighted least-squares fit to the constant
  predictor at the average (`projection`). Each column is solved in units of its largest entry, so the solve does not
  depend on x's units. On this path, a point counts as inside only where every mean is inside by more than √ε of the
  largest row's terms (`clearlyInside`), for the anchor and for every halving toward it. A point on the edge in real
  arithmetic lands inside or outside by rounding, which depends on the units.
- `dampedMove` takes that predicate in place of the model; IRLS's own steps pass the plain validity check as before.

Non-concave fits (negative binomial and gamma identity, Gaussian inverse) keep main's path: from such a start IRLS can
settle on a local optimum below the best (Codex's round-1 cases).

## Verification

- `test_glmNoConstantStart.ts`:
  - #631's rows fit their maximum (1/(8s), 1/4) at every edge scale and more (red on main);
  - Codex's binomial, Poisson and merged-trials cases fit their maxima at s = 1, 3, 11 and 1 + 16/7;
  - a column near the margin gives one answer at s = 1 and 3;
  - rows whose projected start is on the edge give `#NUM!` at every unit main does;
  - Codex's three non-concave fits stay `#NUM!`.
- Mutations that each go red: the projection dropped; the concavity condition dropped; the margin set to 0; the
  halvings judged without the margin; the columns not normalized.
- The verdict is pinned at the units tested; this is not a proof of unit invariance for every design.

## Not in scope

- A start on the edge in real arithmetic: main's own path fits such rows at some units and not others (#681).
