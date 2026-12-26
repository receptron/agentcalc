# Fix: GLM's Gaussian identity fit keeps a column's small entries (part of #637)

## Problem

`GLM` divides each design column by a power of two near its largest entry before fitting. For a column whose entries
span past the doubles' precision, the division rounds the smallest entries to 0 or moves them. A Gaussian identity
fit is the least-squares fit, so a lost entry changes the slope: `[0,1e60]`, `[1e150,1e-280]`, `[-1e150,0]` answered 0
in place of `1e-250`.

## Change

Gaussian identity fits take their columns' powers from `losslessNearOneExponent`, as count fits already do: it backs
off toward a power that divides every entry exactly, never below the headroom that keeps the largest entry's products
in range.

## Scope

Part of #637. The issue's other reproducers stay open, as Codex's consult on the issue split them:

- mixed weight blocks (the logit case at s = 0.49) need a smaller common shift of the information system;
- the observed terms of Poisson, negative binomial and binomial identity overflow before their retry.

## Tests

`test_glmRows.ts`: the issue's rows, with the first x at `1e60` and `1e40`, against Σxy/Σx² computed exactly and
rounded once. Red on main (0 for the first), green here. `test_glm`, `test_glmUnits` and `test_glmRows` pass.
