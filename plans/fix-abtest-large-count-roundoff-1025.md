# fix: BAYES.ABTEST's large-count quadrature over t settles a piece at its integrand's own rounding (#1025)

## Problem

`=BAYES.ABTEST(1E10,1E10,0,800,1.79E308,1)` answered P(pB > pA) high at the fifth digit. A is Beta(a, 1) and B is
Beta(a, 801), so the answer is E[B^a] = (a)₈₀₁/(2a)₈₀₁ (mpmath). The same arms at ordinary counts agree to rounding.

## Root cause

Both routes integrate A's density over t = logit(x) as e^E with E in the hundreds, so the integrand carries a
relative rounding of about ε·|E|, past QUADPACK's 50ε. The ordinary route passes `DENSITY_ROUNDOFF` (#307) so a piece
whose two rules agree to the answer's own relative tolerance is settled. The large-count route's logit branch passed
nothing, so it kept halving pieces on rounding noise until `integrate`'s interval budget ran out, and every piece left
after that returned its first, unrefined estimate. Taking the issue's integrand with the large-count route's own
breaks, `integrate` with `DENSITY_ROUNDOFF` agrees with the reference to rounding, and without it is off as reported.
The breaks place the integrand's peak; they were not the fault.

## Change

- `beta-quadrature-large-count-math.ts`: for P(pB > pA), the logit branch of `integratedOverBeta` passes
  `DENSITY_ROUNDOFF` (now exported from `beta-quadrature-math.ts`) to `integrate`, as the ordinary route does.

## Scope

- Only P(pB > pA), and only the large-count route's logit branch. Its x branches (`takesX`, `asBefore`) integrate
  the density in x, not as e^E over t, and are left as they are.
- The expected loss and the lift interval keep the large route's stopping rule. Passing it to them too moved their
  fixture answers at rounding level in both directions against the references, which this issue does not need.

## Verification

- A scratch differential, origin/main against the branch, over every BAYES.ABTEST arm in the test sources and
  fixtures, all three parts.
- A seeded sweep of large-count arms concentrated near 1 (B separated below A, near-equal, spread out, and the
  arms swapped), equal arms and the issue's rows with βA at and either side of 1, against mpmath references (Miller's
  sum over a whole β, the gamma limit where both αs dwarf the βs' square, ½ for equal arms).
- The issue's row, and βA just past 1, go into `tests/tools/generate_bayes_extreme_prior_reference.py` beside #1017's
  concentrated rows (fixture regenerated); both fail on main.
