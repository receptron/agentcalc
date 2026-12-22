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

## Review round 1 (Codex consult 2, decision (a): port the placement machinery, keep each route's policies)

- The large route's placement helpers (`takesX`, placed spacings, `keptSubnormal`, `logitBreaks` with B's logit
  spreads) move into `beta-quadrature-math.ts`; both routes use them, the large route's answers unchanged (but for the two exceptions under Review round 2 and
  round 5). The ordinary
  route's logit breaks are A's alone: B's would split the deep tails where the difference form is least accurate.
- `interiorBreaks` is shared too, with the large route's break at the scaled B's end, 1/e^u, which a lift over t needs.
- The ordinary route integrates over x only where `takesX` resolves A there, else over t, and answers NaN (#NUM!)
  where A's logit spread covers fewer than `PLACED_SPACINGS` doubles (the large route keeps `asBefore` there).
- The ordinary densities and the series' front take `betaFront` (exported from `special-functions.ts`), the
  deviance form for large shapes.
- A subnormal x is recovered before the conditional loss picks the series or the difference.
- `expectedLossOfB` on the ordinary route (`splitsLossAtHalf`) takes the loss in three exact parts split at ½
  (`lossSplitAtHalf`, Codex consult on round 5): both rates below ½ over A; both above it with the arms reflected,
  p → 1 − p, and swapped; and across it, P(pA > ½)·E[max(½ − pB, 0)] + P(pB < ½)·E[max(pA − ½, 0)]. Every
  conditional loss is read at a point below ½, so no difference of two numbers near 1 is formed, and mass near 1 (a
  U-shaped A, a B near 1) enters through the two probabilities. Rules that chose one orientation (both α > β; B's
  α > β; comparing the mass beyond ½) each failed a case in review. Where a reflected arm cannot be placed the loss
  is taken whole in the arms' own orientation; the large route never splits. Over x the pieces break at ½, as over t
  they break at 0.
- The exact sum is skipped where βA + βB overflows.

## Review round 2

- The ordinary route keeps main's x coordinate wherever a double places A's spread there (`placedInX`), and takes t
  only where it does not: over x each node is its own point, while over t the point's x is rounded beside its exact
  logarithms. A point is read through ln x, which carries ε·|ln x|, so a small mean's spacings count that much less;
  arms such as a prior of 1E18 beside 1E308 are then #NUM! at ordinary counts. The large route keeps its own `takesX`
  and still answers them.
- The ordinary conditional loss takes I_x(α + 1, β)'s recurrence where B's α + 1 rounds, which had dropped the
  difference form's second term (equal arms of 1E16 lost half their loss).
- Arms whose spread spans few doubles' spacings (at least `PLACED_SPACINGS`) hold to the placement bound the large
  route's tests use, `NARROW_AGREEMENT`; the fixture marks them `narrow`.
- The exact-sum guard sits before the route, so it moves large-count answers too: any summable α beside two βs whose
  sum overflows was `#NUM!` from that sum and now takes the quadrature, such as `(0,4294967296,0,4294967296,1,1E308)`,
  now ½. Taken as an exception to large-route compatibility, and pinned.
- Over t the ordinary route also breaks at the logit spreads of A weighted by x, Beta(α + 1, β), where the loss peaks;
  beside a huge β a tiny α spreads A far from it (a prior of 1E-8 beside 1E308).
- `integrate` takes each piece's midpoint and half-width halved before adding where the ends' sum or difference
  overflows (finite logit bounds near the largest double); elsewhere they are computed as before, so other callers
  are unchanged. This is a second exception to large-route compatibility: a large-count formula whose logit pieces
  overflowed, such as `(0,4294967296,0,4294967296,2.51E-307,1)`, moves to its right answer, ½.

## Decisions

- #NUM! for arms no double can place, over a symmetry shortcut for equal arms: the shortcut fixes the site, not the
  class, and the large route already answers #NUM! where an arm's bounds or shape sum overflow (it keeps answering
  arms too narrow to place). `(1000,1000,0,1000,0.5,1E-310)`, which main answered with a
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
  1E-300 to 1E300, with large counts mixed in): the finite answers lost are arms no double places, now #NUM! as
  documented; the large-count answers do not move except where the exact sum overflowed or a piece's midpoint overflowed (both
  above); the moves past the quadrature tolerance checked against mpmath
  (exact beta integrals, or the gamma limit beside a huge β) are all toward it.
