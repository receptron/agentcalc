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

- `beta-quadrature-large-count-math.ts`: for P(pB > pA), where A has a shape below `SMOOTH_SHAPE` (the shapes the
  integral is taken over t alone for), the logit branch of `integratedOverBeta` passes `DENSITY_ROUNDOFF` (now exported
  from `beta-quadrature-math.ts`) to `integrate`, as the ordinary route does.

## Scope

- Only P(pB > pA), and only the large-count route's logit branch. Its x branches (`takesX`, `asBefore`) integrate
  the density in x, not as e^E over t, and are left as they are.
- Only A with a shape below `SMOOTH_SHAPE`, which covers the issue's β at and just past 1. Codex review found that
  the looser stopping rule, applied more widely, moved rows that pass on main past the suite's agreement: concentrated
  arms with βs in the millions, and A near 1 with β from the tens to about a hundred. A sweep over whole βA showed the
  floor still helping most rows there, while moving some further. Those rows, many of which main has off well past
  rounding, are left as they are and filed as #1039, whose fix is a better use of the interval budget rather than a
  looser rule.
- Acceptance: inside the permitted set a changed row may move to about the quadrature's requested relative tolerance
  (`RELATIVE_TOLERANCE`), as a piece is settled once its two rules agree to it, but never past the suite's agreement.
  Where main's budget-exhausted run happened to land closer, the floor answers at that tolerance instead; retrying only
  on an exhausted budget does not separate those rows, as main's run exhausts there too. Outside the set every row is
  bit-identical to main.
- The expected loss and the lift interval keep the large route's stopping rule. Passing it to them too moved their
  fixture answers at rounding level in both directions against the references, which this issue does not need.

## Verification

- A scratch differential, origin/main against the branch, over every BAYES.ABTEST arm in the test sources and
  fixtures, all three parts.
- A seeded sweep of large-count arms concentrated near 1 (B separated below A, near-equal, spread out, and the
  arms swapped), equal arms and the issue's rows with βA at and either side of 1, against mpmath references (Miller's
  sum over a whole β, the gamma limit where both αs dwarf the βs' square, ½ for equal arms).
- A third seeded sweep of concentrated arms with equal αs and prior βs from hundreds to billions, against
  I_1/2(βB, βA) by mpmath quadrature: identical to main.
- The issue's row, and βA just past 1, go into `tests/tools/generate_bayes_extreme_prior_reference.py` beside #1017's
  concentrated rows; both fail on main. Codex's rows with βs in the millions, and with βA at 92 and 97, go in beside
  them, and fail where the looser rule is applied to every A. The fixture is regenerated.
- A sweep over whole βA from 1 to 100 beside B far below, against Miller's sum: the rows with βA below `SMOOTH_SHAPE`
  move by less than the quadrature's tolerance or closer; the rest are identical to main.
