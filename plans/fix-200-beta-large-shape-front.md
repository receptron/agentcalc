# fix #200: the incomplete beta's front with two large shapes

## Problem

`regularizedBetaFromLogs` formed the continued fraction's front x^a (1 − x)^b / B(a, b) as
a·ln x + b·ln(1 − x) − ln B(a, b). With two large shapes the three terms are far larger than their sum, so the front
keeps only a few ulps of its largest term. BINOM.DIST with a large n and k shows it, e.g.
`=BINOM.DIST(568,1E16,5.872E-14,TRUE)`.

The issue's other two rows (x = 1 − p rounding to 1) answer 1 and #NUM! on main, and did when the issue was filed: there
x reads as 1 and the side of the turning point is taken wrongly, which is #193. They are out of scope here.

## Approach

- New pure module `src/engine/functions/beta-front-math.ts`, TOMS 708's BRCOMP form for both shapes from 10 (where
  Stirling's remainder δ holds):
  ln front = ½ ln(a b / (2π (a + b))) − a·(t − ln(1 + t)) − b·(s − ln(1 + s)) − (δ(a) + δ(b) − δ(a + b)),
  λ = a − (a + b) x (the existing `exactLambda`), t = −λ / a, s = λ / b. Each deviance term is non-negative, so the
  sum keeps a few ulps of itself. Near the mean t − ln(1 + t) is `log1pmx`; past |t| = 0.6 (TOMS 708's switch) ln(1 + t)
  is taken from ln x itself, as ln x + ln(1 + b / a), since 1 + t formed from λ has lost its digits there.
- `takesStirlingFront` is the rule; `stirlingLogFront` returns the logarithm and the terms it was summed from.
- In `special-functions.ts`, `betaFront` gives every route that used the direct front (the lower and upper
  continued fractions and the power series) the one front. The vanishing test bounds the rounding of the terms the
  front in use was summed from: for shapes near the largest double the direct terms are infinite while the deviance
  front is not, and bounding by them would keep a vanished front and send the fraction to NaN.
- Below 10 the direct form is unchanged, term for term.

## Verification

- `tests/tools/generate_beta_large_shape_front_reference.py` (mpmath 1.3.0, 60 digits) writes three fixtures, all
  from exact binomial sums at whole shapes or from mpmath's ln Γ:
  - `beta-large-shape-front-reference.json`: the answer at the mean, near it and far on either side;
  - `beta-series-front-reference.json`: a seeded set the power series takes past the turning point;
  - `beta-front-log-reference.json`: ln front itself, in both of the deviance form's branches.
- `tests/engine/test_betaLargeShapeFront.ts`: the rule in both directions, the front against mpmath, the answers, the
  issue's first example, and a seeded property that the deviance front is the direct one within both forms' rounding
  (`BETA_FRONT_SEED`).
- `tests/engine/test_betaNearOne.ts`: the moderate-shape answers it pinned exactly are now held to a few ulps of the
  same exact sums. A census of generated moderate shapes against exact sums found the new front's errors lower on
  average and at worst, so the pin moved by the front's own rounding, not by a loss.
- A differential against main, and mutants of each part of the form and of each route's front.
