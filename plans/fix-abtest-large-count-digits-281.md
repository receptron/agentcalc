# fix: BAYES.ABTEST's digits past LARGE_COUNT trials (#281)

## Problem

Past 2^32 trials, answers far below the quadrature's absolute scale lose digits:

- `lift_interval` of equal all-success arms: the root of the log ratio's distribution function is found by Brent to
  an absolute `ROOT_TOLERANCE`, which is coarse beside an interval of width ~1/n, so the ends lose digits from about
  1E10 trials and are wrong by a factor from 1E14.
- `expected_loss` of a flat A beside a B of all successes: the large-count logit breaks bound the integral by A's own
  tails, and B's transition (where the conditional loss turns) lies beyond them, so the quadrature misses most of the
  integrand (too small at 1E20, 0 at 1E23).

## Approach

- `logRatioQuantile` works on the log ratio's own scale, `rootScale(a, b)` = min(1, spread), the spread of
  ln pB − ln pA from ψ′ ≈ (1 − mean)/α per arm, with 1 − mean taken as β/(α + β) so it neither cancels nor rounds
  away, divided root by root. It is a large-α approximation, floored at the smallest double. The bracket's half-width
  starts at that scale (its doublings extended so the last still passes where e^u overflows, each span taken from
  the log of the first so it does not overflow before the product), and Brent's absolute tolerance is
  `ROOT_TOLERANCE` times it. Shrinking the tolerance while keeping a unit bracket would cost more halvings than
  Brent's iteration cap, so the bracket shrinks with it.
- A shape below 1 holds a quantile far inside the spread (a small β concentrates its mass close to 1), so a
  root found below its own tolerance is sought again (`refinedRoot`) in one search over ln|u| within that tolerance,
  down to the smallest double, its sign the estimate's or, where the tolerance holds 0, the side of 0 the distribution
  puts it. The distribution is smooth over ln|u| across the many decades a β far below 1 spreads it, where a search
  over u itself, round after round, ran out of iterations. A crossing between 0 and the smallest double is answered
  as 0, within that double; where the search finds no other sign change the first estimate stands. Where the first
  search over u, in a bracket about 0, runs out of steps, the root is sought over ln|u| on the side f(0) puts it.
  Samples that are not finite never count as a sign change.
- Ends out of order (an arm too narrow to place can make its quadrature cross away from the quantile) are `#NUM!`.
- The quadrature takes the lift's u itself (`logScale`) rather than e^u: the large-count logit route breaks at the
  scaled B's end, −ln(expm1(u)), and at B's logit spreads scaled the same way from u and ln y, which in x round to
  the end together once u is small (unequal all-success arms).
- The large-count `logitBreaks` extends its low and high bounds over B's placed spreads (`aroundLogit` of the shapes
  after A), so B's transition is inside the integration range.

## Verification

- References for all-success arms: closed forms (Laplace and asymmetric Laplace log ratios; y^b(1 − y) for a flat A),
  and under a prior β below 1 the gamma limit's numerical quantiles, searched on their log magnitude, in
  `tests/tools/generate_bayes_large_count_digits_reference.py` → `bayes-large-count-digits-reference.json`, held to
  the suite's quadrature agreement relative to each answer.
- Ends below the smallest double: two formulas whose quantiles lie closer to 0 answer 0 at each end.
- Old vs new over generated formulas mixing ordinary and large counts (all three parts): run the differential script
  and check each move against mpmath.
