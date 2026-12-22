# fix #307: BAYES.ABTEST at ordinary counts beside priors near 0 or the largest double

## Problem

At ordinary counts (below `LARGE_COUNT` trials) `BAYES.ABTEST` answered far from the exact value beside a tiny or huge
prior shape, and lost digits on an expected loss far below B's mean. The issue's five formulas, and what each turned
out to need:

- `=BAYES.ABTEST(1,1,1,2,0.5,1E-20)`: the ordinary route formed β as `prior + trials − successes` left to right, so
  `1E-20 + 1 − 1` was 0. The large route already counts the failures first (`betaShapes`).
- `=BAYES.ABTEST(0,0,0,0,1E-20,1,"expected_loss")`: the logit bounds were measured from A's centre only, so a shape far
  below 1 lost the mass its weighted integrand holds near t = 0; and the centre `ln(mean / (1 − mean))` is infinite
  where 1 − mean rounds to 0.
- `=BAYES.ABTEST(0,951,480,592,1,1,"expected_loss")`: the density e^E carries E's rounding, ε·|E|, past QUADPACK's 50ε
  roundoff guard, so a piece kept halving on that noise until the shared budget of pieces ran out, leaving later pieces
  unrefined. The cancellation of x·F_B(x) − E[pB]·F_B⁺(x) below B's mean is the issue's third cause; it shows on
  other inputs (a generated differential found `=BAYES.ABTEST(224,896,311,370,0.42…,1.42…,"expected_loss")`).
- `=BAYES.ABTEST(1,1,1,1,0.5,1E-310)` and `=BAYES.ABTEST(0,0,0,0,1E308,1E308)`: exactly 1/2, but no double can place
  these arms: A's mass lies at 1 − x = e^(−1/β), past any logit, and 1E308 arms overflow their shapes' sum.

Beside a huge prior β the generated comparison found two more of the same class, both already fixed on the large
route: the spread `sqrt(αβ / ((α + β)²(α + β + 1)))` overflows its denominator for huge shapes, collapsing every break
to the mean (the lift of `=BAYES.ABTEST(3,3,240,1133,0.0286…,1E200,"lift_interval")`); and the lift's scaled point took
ln(1 − x) as ln(−expm1(ln x)), which rounds a tiny x away, so B's tail beside a huge β read 1.

## Approach (ordinary route only)

- `bayes.ts`: both routes take their shapes from `betaShapes`.
- `beta-quadrature-math.ts` `logitBreaks`: centre ln α − ln β; bounds from min(centre, 0) and max(centre, 0); a break at
  0; none when a bound is not finite, and `overBeta` answers NaN (#NUM!) there and where an arm's shapes overflow their
  sum, as the large route does (Codex consult, decision (a)).
- `overBeta` passes `DENSITY_ROUNDOFF` (the answer's own relative tolerance) to `integrate`'s new optional `roundoff`,
  which defaults to QUADPACK's 50ε for every other caller.
- `overBeta` takes an answer below `LIFT_BELOW` again with g lifted toward 1 (`lifted-integral-math.ts`), since the
  tolerance relative to such an answer reaches the subnormal range.
- `spreadOf` factor by factor and `scaledPoint` through log1p below x = 1/2, as the large route takes them.
- `beta-loss-series-math.ts`: below B's mean the loss is a series of positive terms, taken only where its ratio bound
  settles it within `MAX_TERMS`; the difference form stands elsewhere.

## Decisions

- #NUM! for arms no double can place, over a symmetry shortcut for equal arms: the shortcut fixes the site, not the
  class, and the large route already answers #NUM! there. `(1000,1000,0,1000,0.5,1E-310)`, which main answered with a
  correct 0, becomes #NUM! too.
- The loss as ∫ F_B(y)(1 − F_A(y)) dy would be cancellation-free but changes the integration variable for both routes;
  out of scope here.

## Verification

- `tests/tools/generate_bayes_extreme_prior_reference.py` (mpmath, 60 digits) writes
  `tests/engine/fixtures/bayes-extreme-prior-reference.json`; `tests/engine/test_bayesExtremePriors.ts` holds the
  formulas to `FORMULA_AGREEMENT` (beside a huge β by the gamma limit, Gamma(α)/β, in closed form), the series' points to `SERIES_AGREEMENT`, the #NUM! cases, and the series' and the
  lift's abnormal inputs.
- The pins of main's ordinary-count answers (errors included) in `test_bayes.ts` are retired: their formulas now hold to references in the new fixture, two deep tails beside a B whose mean is near 1 only to the suite's agreement, as the difference form still cancels there. The cutoff test checks `isLargeCount` and equal arms on both sides, since the two routes now answer alike there.
- Old (origin/main) and new answers compared over generated ordinary-count formulas (all three parts, priors from
  1E-300 to 1E300): no finite answer lost; the moves past the quadrature tolerance checked against mpmath.
