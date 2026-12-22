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
  away. The bracket's half-width starts at that scale (its doublings extended so the last still passes where e^u
  overflows), and Brent's absolute tolerance is `ROOT_TOLERANCE` times it: an absolute tolerance alone left the
  bisection more halvings than Brent's iteration cap, so such intervals were `#NUM!` once the tolerance shrank.
- A shape below 1 holds a quantile far inside the spread (its tail is a point mass near 1 with a thin tail), so a
  root found below its own tolerance is sought again within that tolerance, relative to itself (`refinedRoot`, a few
  rounds at most); a round without a sign change keeps the estimate it has.
- The large-count `logitBreaks` extends its low and high bounds over B's placed spreads (`aroundLogit` of the shapes
  after A), so B's transition is inside the integration range.

## Verification

- Closed forms for all-success arms (Laplace log ratio; y^b(1 − y) for a flat A) in
  `tests/tools/generate_bayes_large_count_digits_reference.py` → `bayes-large-count-digits-reference.json`, held to
  the suite's quadrature agreement relative to each answer.
- Old vs new over generated formulas mixing ordinary and large counts (all three parts): run the differential script
  and check each move against mpmath.
