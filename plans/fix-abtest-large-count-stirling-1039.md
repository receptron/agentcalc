# fix: BAYES.ABTEST's large-count probability takes A's logit density by Stirling's form (#1039)

## Problem

At large counts with A concentrated near 1 and B far below it, `BAYES.ABTEST`'s P(pB > pA) was off far past
rounding for A's β from `SMOOTH_SHAPE` up: `=BAYES.ABTEST(1E10,1E10,0,400,1.79E308,6)` against Miller's finite sum
over A's whole β (mpmath). #1034 fixed A's β below `SMOOTH_SHAPE` and left this range open.

## Root cause

The large-count route integrates A's density over t = logit(x) as exp(α·ln x + β·ln(1 − x) − ln B(α, β)). Beside a
huge α, β·ln(1 − x) and ln B are each about β·ln α, many times the exponent they cancel to. Each rounds at an ulp of
its own size, so the integrand carries a relative noise of about ε·β·ln α, past QUADPACK's 50ε. `integrate` halves
the first pieces on that noise until its shared interval budget runs out, and every later piece, where most of the
answer is, keeps its first estimate. That is the issue's "budget exhausted".

Spending the budget better does not fix it alone. A trial that only halved the widest disagreement first fixed the
large errors, but its converged answer for the larger βA still carried the noise's bias, so rows main answered within
the suite's agreement by luck (#1034's rows with βA near a hundred) moved past it: the effect #1034's review saw with
a looser stopping rule. The density's rounding is the fault; the budget order decides only how much of it shows.

## Change

- `special-functions.ts`: `stirlingRemainder(x)`, ln Γ(x) less Stirling's formula for any x > 0 (the series from
  `STIRLING_FROM`, ln Γ itself below it).
- `distribution-families-math.ts`: `largeShapeLogitDensity` takes its remainders from `stirlingRemainder`. Its form,
  √(αβ / 2π(α+β))·e^(−f − δ) with f from λ through log1pmx, is exact for any shapes; with the remainders defined
  below `STIRLING_FROM` it stays accurate beside one huge shape however small the other. Where λ rounds to −α or β
  it reads 0, in a tail far below anything the integral keeps. Its existing callers (both
  shapes past TOMS 708's least) get the same bits.
- `beta-quadrature-large-count-math.ts`: for P(pB > pA), where A's smaller shape is at least `SMOOTH_SHAPE`, the logit
  branch takes A's density by that form at every point, not only near the mean of two large shapes.
- `quadrature.ts`: `integrateWidestFirst`, `integrate` with the open piece whose rules disagree most halved first,
  the tree summed in `integrate`'s order. Where the whole tree, every first piece counted, fits in the budget it
  answers the same bits; where B's upper tail still rounds past 50ε and the budget runs out, the later pieces are
  refined before that noise is. The large-count probability's logit branch uses it only where A's smaller shape is
  from `SMOOTH_SHAPE` to `WIDEST_FIRST_LARGEST_SHAPE`: on far narrower arms (equal arms, or one failure, at prior βs
  in the tens of millions) it lands further from the reference than depth first, which those keep.

## Scope

- Only P(pB > pA) on the large-count route's logit branch (`far` set). The expected loss and the lift interval keep
  their density and `integrate`; the x branches are unchanged.
- Stirling's form only for A's smaller shape at or above `SMOOTH_SHAPE`. Below it #1034's rounding floor and
  `integrate` apply unchanged. At those shapes ln B is negative, so A's density lift (`densityLogLift`) is 0 and
  Stirling's form needs none.
- Left open: arms in the gamma limit with prior βs from thousands to tens of millions (the mirrored-gamma sweep) are
  still off past rounding, as on main; there B's tail spends the budget and widest-first is not used.

## Verification

- A scratch differential, `origin/main` against the branch, against mpmath references, over seeded sweeps covering
  #1017's, #1034's and #1039's families (listed in the PR body).
- Every BAYES.ABTEST arm in the test sources and fixtures, all three parts: the loss and the lift interval are
  identical; the probability changes only on rows the change covers.
- `integrate` (copied from `origin/main`) beside `integrateWidestFirst` over generated integrands: every answer that
  differs is one where `integrate`'s budget ran out.
- `tests/tools/generate_bayes_extreme_prior_reference.py`: the issue's rows, βA at `SMOOTH_SHAPE` and past a hundred,
  the arms swapped, two rows that need widest-first, and two far narrower rows that need depth first, beside #1034's
  rows; fixture regenerated.
- `tests/engine/test_stirlingRemainder.ts`, `tests/engine/test_integrateWidestFirst.ts`.
