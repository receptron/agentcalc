# Fix: BAYES.ABTEST's large-count probability for an arm under a double's spacing (#1031)

## Problem

Equal arms must answer P(pB > pA) = ½, but at large counts beside a huge prior α they answered 0:
`=BAYES.ABTEST(0,1E20,0,1E20,1E300,1)`, `=BAYES.ABTEST(0,1E40,0,1E40,1E100,1)`. Equal flat-prior arms of 1E40 trials,
`=BAYES.ABTEST(1E40,2E40,1E40,2E40)`, answered 0 the same way and were pinned at 0 as main's answer.

## Root cause

An A whose logit spread spans too few doubles to place (`PLACED_SPACINGS`) is integrated over x as before (`asBefore`).
Where A's spread in x is also under about one double's spacing at its mean, the nodes can miss A or sample it poorly.
In #1031's rows the quadrature's breaks about A round together or to 1 and no node reads A's density, so the integral
is 0 whatever the truth; elsewhere it can read a spike and give a value past 1 that the caller clamps to 1, or a
rough value. In a seeded sweep of equal arms the answers break down at about one spacing.

## Fix

For P(pB > pA) only, on the large-count route, an A whose spread in x is under one spacing (`placedSpacingsInX`, a
placement heuristic) and which is not placed over t (`isUnheld`) is no longer integrated, beside a B whose shapes are
both finite and at least 1 (`hasSettledTail`). P(pB > x) falls with x, so its values at A's outermost logit spreads bracket the
answer. Those spreads are widened past the rounding of A's centre, taken through α/β where that ratio is a normal
double, and of the points read there. The only ends accepted (`agree`) are ordered within [0, 1] and either equal or
both normal with a relative gap, taken by division, within the quadrature's tolerance; the answer is then their mean; otherwise it is `NaN` (`#NUM!`), as the ordinary route answers for an
arm it cannot place.

- Equal or near-equal unheld arms now answer `#NUM!` (main: 0).
- Unheld arms far apart answer 0 or 1 (main: 0 either way, so a B far above A was wrong).
- An unheld A beside a B its spread leaves near flat answers B's distribution there (main: 0), such as
  `=BAYES.ABTEST(1E40,2E40,2,6,1.5,1.5)`.
- Probabilities outside the new branch, and the expected loss and lift interval everywhere, are unchanged.

## Scope

- Probability only, as #1031 asks. The expected loss and the lift interval still integrate an unheld A as before.
  Their integrands are monotone too, so a bracket could serve them, but that is a separate change.
- A B with a shape below 1, or one past the largest double, keeps the integral: the large-count route's distribution
  for a shape below 1 is the series whose accuracy is not established, and it loses such tails on main as well, beside
  a placed A too. An all-success B with a prior β below 1 beside an unheld A so keeps main's 0 where 1 is right.
- The bracket is conservative. Its window is A's outermost spreads, wide so that the mass it leaves out stays
  negligible beside small answers; unheld arms whose centres lie inside it answer `#NUM!` even where they are many
  combined spreads apart, such as `=BAYES.ABTEST(2E31,4E31,2E31,3.99999999999999E31)` (main: a clamped 1) and
  `=BAYES.ABTEST(0,1E40,0,1.0000000000001E40,1E300,1)` (main: 0). Ends that differ but are subnormal answer `#NUM!`
  too, as no relative gap can be read from them.
- Where B's tail underflows at both ends, the bracket answers what the tail evaluator reads there:
  `=BAYES.ABTEST(1E40,1E80,10000,1.43575E44,1,1)` answers 0 whose truth is the smallest subnormal, as main does.
- The ordinary route is unchanged: it already answers `#NUM!` where it cannot place an arm.
- Unheld arms whose logit centres lie within the rounding of each other's, though many spreads apart, answer `#NUM!`:
  no point a double reads separates them. Main answered 0 there whichever arm was the higher, as it does for every
  unheld A whose integrand the nodes do not read.
- Arms with a spread of one to a few spacings keep `asBefore`'s answer and its error.
- #1039 (the logit branch for A with a shape from 3 to 100) is a separate path and is not touched.

## Tests

- `tests/engine/test_bayesExtremePriors.ts`: the issue's rows, equal 1E40 and 1E300 arms and equal arms just under one
  spacing answer `#NUM!`; unheld arms far apart answer 0 and 1 either way round, comparable shapes included; a
  subnormal bracket past the tolerance answers `#NUM!`; `bracketedUpperTail` refuses ends out of order, outside
  [0, 1], distinct and subnormal, or just past the tolerance, and answers the mean just within it; a B past the
  largest double keeps main's answer.
- `tests/tools/generate_bayes_extreme_prior_reference.py`: an unheld A at ½ beside Beta(3.5, 5.5), whose bracket ends
  differ in their last digits, against P(pB > ½) by mpmath (fixture regenerated).
- `tests/engine/test_bayes.ts`: `1E40,2E40,1E40,2E40` leaves the "as before" pins; equal arms just past one spacing,
  and a tiny-shaped B beside an unheld A, join them.

## Verification

Scratch differential, main against the branch, over every BAYES.ABTEST arm in the test sources and fixtures (all three
parts) and seeded sweeps of #1031's, #1034's, #1017's and #976's families plus random arms.
