# fix: BAYES.ABTEST and BAYES.BINOMIAL past 2^53, where a double can place the arms (#280)

## Problem

With counts past 2^53, such as the issue's, `BAYES.ABTEST`'s probability answered 0 and `BAYES.BINOMIAL`'s β was 0.
Two causes, each enough on its own:

1. The arm's shapes were summed left to right: `priorB + trials - successes` adds the prior to the trials first, and
   past 2^53 that sum can round the prior away, so the failures' shape came out 0 in the issue's cases.
2. The quadrature's logit centre, `log(mean / (1 - mean))`, is infinite where `1 - mean` rounds to 0, as it can when α
   is far larger than β; every break was dropped and the density integrated to 0.

## Fix

- **Only large counts take the routes below** (review 21). Three review rounds in a row found
  `BAYES.ABTEST`'s expected loss or tail less accurate than main at ordinary counts, where main's answer was right, so
  `isLargeCount` (large-count-math.ts) permits them only where either arm's trials reach `LARGE_COUNT`, 2^32. That is a
  compatibility policy, not a bound for every prior: it is where an all-success arm with a flat prior, spread about 1/n
  near 1, spans `PLACED_SPACINGS` doubles' spacings (a prior shape far from 1 can be narrower at fewer trials, such as
  zero trials with a prior of (1E17, 1)). Below it, the
  probability, the expected loss and the lift interval are main's computation exactly: the shapes summed left to right
  and main's quadrature (`beta-quadrature-math.ts`, `ORDINARY_COUNT_QUADRATURE`). Past it, the shapes count the failures
  first and `beta-quadrature-large-count-math.ts` (`LARGE_COUNT_QUADRATURE`) integrates; `ab-test-math.ts` takes either
  as a `BetaQuadrature`. Review 20's general loss series and review 22's β = 1 case are removed; the underflow retry
  stays on the large-count route only (review 22: `=BAYES.ABTEST(0,10,8E15,8E15,1,1,"expected_loss")` cancelled to 81%
  error there, and `=BAYES.ABTEST(4375598916,4375598916,0,37,0.5,1)` rounded to 0 where four of the smallest doubles are
  right). There a B whose mean is past ½ takes its loss, at points x past ½ only, in the complement form (1 − E[pB])·F_B′(x)
  − (1 − x)·F_B(x), B′ = Beta(αB, βB + 1), which needs no case per β (review 23: `=BAYES.ABTEST(0,2,2.7E15,2.7E15,1,2,"expected_loss")` cancelled to 0;
  review 20's series does not reach it, since that loss comes from x within B's spread of its mean). At x ≤ ½ the
  complement's terms are each about x/2 and cancel, so the difference form stays there (review 24:
  `=BAYES.ABTEST(0,8E15,0,0,1,0.5,"expected_loss")` was 41% low with the mean alone choosing). A logit
  point whose x rounds to 0 keeps the subnormal e^(ln x), and an `overBeta` answer of 0 or below the smallest normal
  double is taken again with g scaled by 2^64 and divided back; a true zero stays 0. A finite large-count loss is capped at E[pA], taken through the smaller shape's ratio to the larger
  (`beta-mean-math.ts`, review 28: 1/(1 + β/α) overflowed to a ceiling of 0 at a prior shape beside 1E308 trials), since max(pA − pB, 0) ≤ pA: the quadrature's
  mass of A can run a few ulps past 1 (review 27: `=BAYES.ABTEST(5.6E15,5.6E15,0,5.6E15,1,1,"expected_loss")` read
  1.0000000000000004). Main's ordinary-count errors at prior
  shapes near 0 or the largest double stay (#307). `BAYES.BINOMIAL` still counts the failures first at every count: one
  rounding where `trials − successes` is exact, as it is below 2^53, so not worse than main there; past 2^53 the
  subtraction can round first (`=BAYES.BINOMIAL(3,2^54,1,6)`: exact β 2^54 + 3, main 2^54 + 4, here 2^54).
- `betaShapes` (conjugate-posterior-math.ts, pure) counts the failures before adding the prior. `BAYES.BINOMIAL`'s
  `betaPosterior` reads its shapes through it at every count; `BAYES.ABTEST`'s arms do only where either arm has
  `LARGE_COUNT` (2^32) trials or more, and below that sum main's way, the prior first.
- `logitBreaks` takes the centre as `log α - log β`, the same logit of the mean, without the cancellation.
- With β kept, a density narrower than a double's spacing near 1 is no longer resolved over x (equal arms with a prior β
  of 3 answered 0.509 just below 2^53): `overBeta` integrates a density whose spread spans too few doubles at its mean
  over the logit, where it is wide. There the density near the mean of two large shapes is Stirling's form without its
  division by x(1 − x) (`largeShapeLogitDensity`), so large shapes do not cancel, and breaks are placed around the centre
  at the logit's own spread, which the x breaks lose once they round to 1.
- A shape of 1 takes its tail in closed form, `1 − (1 − x)^β` or `x^α`: the series lost it once the other shape was
  huge, so equal arms near the largest double's square root answered `#NUM!`.
- The supported range, stated after three review rounds found inputs past it one regime at a time: over the logit an arm
  is integrated only where its logit spread spans `PLACED_SPACINGS` doubles' spacings about its centre, ε·max(|t|, 1),
  since a double places a node t, and x from it, only to that. Only A, the variable, is held to it: a B too narrow to place
  is a step its breaks place to within A's own placement (review 13: holding B too lost main's answers wherever a small
  prior shape or the loss sent a wide A over t). An A that cannot be placed is integrated as main
  integrates it (`asBefore`), so main's error stays where those agree (review 14, the owner's choice: each round found another
  unplaced input where `#NUM!` or a shortcut lost main's answer; a point at A's mean was tried in review 13 and dropped). An
  A whose shapes' sum overflowed has no spread and stays `#NUM!`, where main answers 0 or `#NUM!`. Whether the two orders sum to 1 also needs the regularized beta to take the right tail where
  one shape is far larger than the other, which #297 (#288) fixed in main and is merged here. Both arms' logit spreads give
  breaks, B's where the integrand is its distribution, and a lift's scaled B its end at 1/scale. Past the placement bound A is integrated by main's method, on this PR's shapes, spreads and tails. Within it, agreement falls as the spread nears that bound: a node's density and tail are read up to a
  double's placement away, so the relative error grows with the tail's depth z = √(−2 ln p), taken as at least 1, over
  the spacings the narrower arm's spread spans, on top of the agreement every quadrature here is held to. That bound is stated for the pinned references, below
  2^53 and past it, not for every placed arm: deeper tails miss it, as main does at the example in the PR body, and go to
  #290 (review 11). Equal tiny-mean arms integrated over x, review 11's other example, miss it only on the beta series
  alone: with the gamma limit `(1E13,1E300,1E13,1E300)` meets it (review 20). A smooth arm of a tiny mean is integrated over x wherever x spans more doubles than the logit and
  enough to be placed, as main integrates it (review 12: `(1E16,1E50,1E16,1E50)` was `#NUM!` here, 0.49999998 on main). The tests bound by `PLACEMENT_ERROR_PER_DEPTH` against mpmath references (review 7: a balanced
  comparison just inside the bound was off by more than `NARROW_AGREEMENT`). Main loses accuracy the same way below
  2^53 as the counts near it. Arms far apart, such as B's shapes 1.5 and 1E18 beside A's 1.5 and 1, were wrong on main
  and here before #297, from two sources (reviews 8-9): B's regularized beta took the wrong tail, which #297 (#288) fixed, and A's lower logit bound, about −45 here, leaves out A's mass below it, where B's survival is
  nearly 1, which still holds; that second part is already a few parts in 1e5 at B's 1E17.
- A shape whose sum with the other passes the largest double has no resolved spread, so it is not integrated over x
  as a wide one. Where that is A, the integrated arm, it answers `#NUM!` (review 10); an overflowed B alone is a
  step beside A and answers (`BAYES.ABTEST(1,2,1E308,1E308,0.5,1E308)` is 0.9999999999998926).
- Each logit bound is measured from 0 as well as from A's centre: over t the density falls as e^{αt} below 0 and
  e^{−βt} above it, so a shape far below 1 puts the centre far out while the weighted integrand can still matter near t = 0 (review 7:
  `=BAYES.ABTEST(1,1,1,2,0.5,1E-20)` lost most of its probability, and `expected_loss` of a prior α of 1E-20 also on
  main).
- A tail bound past the largest double (a prior shape near the smallest double) answers `#NUM!` rather than failing
  to build its breaks.

## Scope

- Not here: `expected_loss` and `lift_interval` past 2^53 still lose their digits through an absolute tolerance and a
  cancellation in their own integrands (#281).
- Other `log(x / (1 - x))` sites (ordlogit, glm links, location-scale families, garch) take the logit of a
  probability, not of a shape ratio, and are not changed.

## Verification

- `tests/engine/test_bayes.ts`: `BAYES.ABTEST` on Beta(1 + s, 1) arms against the closed form α_B / (α_A + α_B), at
  counts below and past 2^53; equal arms answer 1/2 and a density integrates to 1 where both shapes are large or one
  is far beyond the other, to the agreement a double's placement of x allows past 2^53; `betaShapes` and
  `BAYES.BINOMIAL` keep the prior of 1. Reverting either cause alone turns
  the past-2^53 cases red; reverting the posterior's sum turns the `BAYES.BINOMIAL` case red.
