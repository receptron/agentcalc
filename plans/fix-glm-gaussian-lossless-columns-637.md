# Fix: GLM's Gaussian identity fit keeps a column's small entries (part of #637)

## Problem

`GLM` divides each design column by a power of two near its largest entry before fitting. For a column whose entries
span past the doubles' precision, the division rounds the smallest entries to 0 or moves them. A Gaussian identity
fit is the least-squares fit, so a lost entry changes the slope: `[0,1e60]`, `[1e150,1e-280]`, `[-1e150,0]` answered 0
in place of `1e-250`.

## Change

The rule is stated as what is permitted (review rounds 1 and 2 found four inputs past narrower rules):

- GLM fits the near-1 design exactly as before, for every family and link.
- Only for Gaussian identity, and only where dividing some column near 1 would round an entry, it also fits a
  candidate design with those columns divided by `exactNearOneExponent` (the near-1 power backed off to one dividing
  every entry exactly), where that keeps every entry (`glm-gaussian-exponent-math.ts`).
- The candidate is answered only where it fits, its residual sum of squares, computed exactly from the supplied
  columns and the mapped-back coefficients, is strictly the smaller, its reported deviance is no larger, and it answers
  every cell the near-1 fit answers as a finite number. Otherwise the near-1 answer stands.

So no input loses a fit or a statistic the near-1 design answers, and a changed answer is a better least-squares fit.

`exactNearOneExponent` is split out of `losslessNearOneExponent`, which is now `max(exact, headroom)`; old and new
`losslessNearOneExponent` were run side by side over generated columns (signed, zero, subnormal, non-finite) with no
difference. Count fits keep `losslessNearOneExponent`.

## Scope

Part of #637. The issue's other reproducers stay open, as Codex's consult on the issue split them:

- mixed weight blocks (the logit case at s = 0.49) need a smaller common shift of the information system;
- the observed terms of Poisson, negative binomial and binomial identity overflow before their retry.

## Tests

`test_glmGaussianColumns.ts`, slopes against Σxy/Σx² and intercepts against the least-squares formula, computed exactly
and rounded once:

- the issue's rows, with the first x at `1e60` and `1e40` (red on main);
- review cases: an entry only an unfloored exact shift keeps; an exact shift whose products overflow (the near-1 fit
  stands, its SE mapping back exactly); largest square and largest product on different rows; tiny outcomes beside a
  constant, in four units each; cross products that cancel, in five units; a candidate whose means round onto the
  outcomes (the near-1 fit's finite statistics stand); a candidate whose rounded means report a far larger deviance (the
  near-1 fit's, within a factor of the exact least-squares RSS, stands).
