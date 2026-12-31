# fix: BAYES.ABTEST's quadrature places P(pB > pA) where A's density near 0 meets B's distribution (#973)

## Problem

Where B lies far below A's bulk, P(pB > pA) = ∫ f_A(x) P(pB > x) dx has its mass where A's density near 0,
x^(αA − 1), meets B's distribution, which there falls as Γ(αB, βB·x) on the scale 1/βB. Neither arm's breaks are
there: B's spread is about √αB/βB, far short of that scale for a tiny αB, and A's breaks start at A's bulk. The
integrand lies inside one wide piece whose rules both read it as 0, so the quadrature misses almost the whole answer
of `=BAYES.ABTEST(3,5,0,1E9,1E-16,1)`. The large-count quadrature misses it alike (`=BAYES.ABTEST(3,5,0,1E15,1E-16,1)`).

The issue names a tiny αB. The same gap opens for any αB where A's α is large enough that the product peaks past B's
breaks (about (αA − 1)/βB), and on the ordinary quadrature route as well as the mirrored one:
`=BAYES.ABTEST(50,60,0,1E6,1.5,1)` lost a large part of its answer.

## Change

- `src/engine/functions/beta-quadrature-math.ts`: `tailProductBreaks(a, b)` places breaks at the spreads of the
  integrand's own shape near 0, Beta(αA + αB, βA + βB): A's density x^(αA − 1)·e^(−βA·x) times B's distribution in its
  gamma tail, (βB·x)^(αB − 1)·e^(−βB·x). It places them only where that shape is a peak of its own and its form holds:
  its mean more than one of A's spreads below A's mean, at least twice B's mean (B's gamma tail holds only where βB·x
  is a multiple of αB), and below ½; it keeps those below A's mean and ½. Where the product's second-shape sum
  overflows though each arm's does not, its moments come from halved shapes. Elsewhere breaks only split the tolerance
  and cost digits (equal huge arms, means near 1, narrow arms a few spreads apart). The rule went through narrower
  forms in review, each with a counterexample; it now says what the breaks describe rather than where they must not
  go. The ordinary `overBetaUpperTail` adds them; `overBeta` (loss, lift) does
  not, as those integrands do not fall with B's distribution there and extra pieces only split their tolerance.
- `src/engine/functions/beta-quadrature-large-count-math.ts`: the large-count `overBetaUpperTail` adds them beside
  the product peak's breaks.

## Scope left out

- The mirror image, B's β tiny beside a huge α with A's mass near 1, reaches the exact sum on the mirrored route
  (A's α summable) and was not reported; it is not changed here.
- #972 (A's β near the smallest double) is a different failure, the logit tail bound overflowing; it gets its own PR.

## Verification

- `tests/tools/generate_bayes_exact_sum_reference.py` gains the issue's three rows and a seeded batch of mirrored
  arms with B's α tiny and its β up to past LARGE_COUNT. On main the new rows fail; with the change they pass.
- `tests/tools/generate_bayes_extreme_prior_reference.py` gains rows on the ordinary quadrature route (neither α
  summable), referenced by integrating A's distribution against B's density over ln pB, where mpmath's tail of B
  does not converge.
- Scratch differential (not committed): every BAYES.ABTEST arm in the test sources and fixtures, all three parts, on
  main and on the branch. The loss and the lift interval are unchanged on every row; the probability changes on a few
  rows, none further from its reference. A seeded random sweep of arms across priors, counts and both routes, each
  changed row checked against mpmath: none further from its reference beyond rounding.
