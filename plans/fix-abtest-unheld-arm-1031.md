# Fix: BAYES.ABTEST's large-count probability for an arm no double holds (#1031)

## Problem

Equal arms must answer P(pB > pA) = ½, but at large counts beside a huge prior α they answered 0:
`=BAYES.ABTEST(0,1E20,0,1E20,1E300,1)`, `=BAYES.ABTEST(0,1E40,0,1E40,1E100,1)`. Equal flat-prior arms of 1E40 trials,
`=BAYES.ABTEST(1E40,2E40,1E40,2E40)`, answered 0 the same way and were pinned at 0 as main's answer.

## Root cause

An A whose logit spread spans too few doubles to place (`PLACED_SPACINGS`) is integrated over x as before (`asBefore`).
Where A's spread in x is also narrower than one double's spacing at its mean, no double lies inside it: every node of
the quadrature reads A's density as 0 (or, by chance, as a spike), so the integral is 0 whatever the truth, or a
value past 1 that the caller clamps to 1. The equal-arm sweep shows the break at one spacing: below it the answer is
off by up to the whole answer, at and above it by at most `asBefore`'s known error.

## Fix

For P(pB > pA) only, on the large-count route, an A held by no double over x (`placedSpacingsInX` below one) and not
placed over t (`isUnheld`) is no longer integrated. P(pB > x) falls with x, so its values at A's outermost logit
spreads, widened past the rounding of A's centre and of the points read there, bracket the answer. Where the two agree
to the quadrature's relative tolerance, the answer is their mean; otherwise it
is `NaN` (`#NUM!`), as the ordinary route answers for an arm it cannot place.

- Equal or near-equal unheld arms now answer `#NUM!` (main: 0).
- Unheld arms far apart answer 0 or 1 (main: 0 either way, so B far above A was wrong).
- Every other row, and the expected loss and lift interval everywhere, are unchanged.

## Scope

- Probability only. The loss and the lift interval still integrate an unheld A as before; with no monotone g there is
  no bracket, and nothing in #1031 needs them.
- The ordinary route is unchanged: it already answers `#NUM!` where it cannot place an arm.
- Unheld arms whose logit centres lie within the rounding of each other's, though many spreads apart, answer
  `#NUM!`: no point a double reads separates them. Main answered 0 there whichever arm was the higher, as it does for
  every unheld A whose integrand no double reads.
- Arms with a spread of one to a few spacings keep `asBefore`'s answer and its error.
- #1039 (the logit branch for A with a shape from 3 to 100) is a separate path and is not touched.

## Tests

- `tests/engine/test_bayes.ts`: the issue's rows and 1E40 equal arms answer `#NUM!`; unheld arms far apart answer 0
  and 1 either way round; the 1E40 row leaves the "as before" pins.

## Verification

Scratch differential, main against the branch, over every BAYES.ABTEST arm in the test sources and fixtures (all three
parts) and seeded sweeps of #1031's, #1034's, #1017's and #976's families plus random arms.
