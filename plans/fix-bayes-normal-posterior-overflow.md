# Fix: BAYES.NORMAL's posterior update overflows before its division (#312)

## Problem

`normalPosterior` forms μn = (κ0·μ0 + n·x̄)/κn and βn's shift κ0·n·(x̄ − μ0)²/(2κn) as plain quotients. A product in
either can pass the largest double where the quotient is a double:

- κ0·μ0 overflows, and μn is infinite: `=BAYES.NORMAL({1},1E10,1E300,1,1,0.95)` answers `#NUM!`, though μn is 1E10.
- κ0·n·(x̄ − μ0)² overflows, and βn is infinite: `=BAYES.NORMAL({1E10,1E10},0,1E300,1,1,0.95)` answers `#NUM!`.
- An infinite factor meets a 0, and the shift is NaN, so βn is NaN and the answer `#DIV/0!` as if the posterior were
  improper: without data, (x̄ − μ0)² overflows and is multiplied by n = 0 (`=BAYES.NORMAL(A1:A2,1E200,1,1,1,0.95)` over
  blanks); κ0·n overflows where x̄ = μ0 (`=BAYES.NORMAL({1,1},1,1E308,1,1,0.95)`); the reference prior's κ0 = 0 meets
  data far from 0 (`=BAYES.NORMAL({1E160,1.000000000003E160})`).
- The denominator 2κn overflows where κ0 is past half the largest double, so the shift is 0 and βn finite but wrong:
  `=BAYES.NORMAL({1},0,1.7976931348623157E308,1,1,0.95)` answers βn = 1, where it is 1.5.

## Fix

- A pure rule in `src/engine/functions/normal-posterior-update-math.ts`: `updatedMean` and `updatedShift` keep main's
  plain quotient wherever its numerator and denominator are both finite, so those answers are main's bit for bit.
- Elsewhere the quotient is rebuilt from the weights n/κn and κ0/κn, each at most 1, and the half gap
  h = x̄/2 − μ0/2, which cannot overflow:
  - μn = 2·(μ0/2 + (n/κn)·h), the issue's μ0 + n·(x̄ − μ0)/κn halved, since n·(x̄ − μ0)/κn alone can pass the
    largest double where μn does not. Its roundings can still carry it past the larger of μ0 and x̄ (to infinity at an
    exact mean of the largest double), so it is clamped between μ0 and x̄, where a weighted mean of the two lies.
  - the shift = 2n·(κ0/κn)·h², the ratio taken first, as the issue suggests. Where κ0 ≤ 1 the ratio κ0/κn can fall
    below the normal doubles and lose digits, so there κ0 multiplies h before the division. Both orders multiply by
    2n before the second h, so without data the shift is 0 for any finite h.
- Each quotient decides on its own parts: a finite plain mean is kept where the shift is rebuilt, and the other way round.
- `updated` in `conjugate-posterior-math.ts` routes μn and the shift through the rule; the summary, κn, αn and the
  interval are unchanged.

Deciding on the numerator and denominator rather than on the quotient: a finite quotient whose denominator 2κn
overflowed is the wrong 0 above, so the rule "rebuild only where main's answer is not finite" would keep it. Main's
answers change only there, where κ0 is past half the largest double; everywhere else a finite answer is main's.

## Limits

- Near the largest double, finite or `#NUM!` follows the rebuilt shift's rounding and the β sum's, as with `VAR.PARAM`
  (#319) and `SHARPE` / `SORTINO` (#328): the decision is not rechecked at higher precision. Over generated rebuilt
  inputs near the threshold (MAX plus half a unit in the last place), every answer on the wrong side had an exact βn
  within a couple of units of it with μ0 = 0, and within a few with a nonzero μ0, where the half gap rounds a subtraction; for example `=BAYES.NORMAL({6.94404231926147E154,6.94404231926147E154},0,0.07745,1,1,0.95)`
  answering `#NUM!` below the largest double. The test pins such cases on both sides as engine snapshots, and checks with
  mpmath that each lies inside the stated band.

## Scope

- In: μn and βn's shift in `BAYES.NORMAL`'s update, wherever a product or 2κn overflows, or 0 meets an infinite factor.
- Out, with the reason:
  - The data summary: x̄ as a plain sum over n, and the squared deviations, overflow where the data's sum or spread
    passes the largest double. This is the summary, not the update, and has its own cancellation questions.
  - Underflow in the plain quotients: κ0·μ0 or κ0·n·(x̄ − μ0)² can fall below the doubles while the quotient is a
    normal double, as without data at κ0 = μ0 = 1E-300, where μn is 0 rather than μ0. Those answers are finite on main
    and kept, as the issue asks only about overflow.
  - The interval's own accuracy near the median and at tiny levels (#311, #318).

## Verification

- Every issue formula reproduced on main first, its answer recorded.
- References from mpmath at high precision from the exact binary inputs, in
  `tests/tools/generate_bayes_normal_update_reference.py`, printed and pasted, never hand-edited.
- Old against new over generated data and priors of wide magnitudes, including the reference prior, κ0 at the
  largest and smallest doubles, and a NaN prior mean, compared with `Object.is` on all six outputs and errors as
  strings: every changed answer must have a plain part that is not finite, every finite answer that changes must have
  2κn infinite, and the changed answers are checked against mpmath.
- Tests: the issue's formulas, each overflow route, the reference prior, no data, κ0, α0 and β0 at their edges, NaN,
  a genuine overflow still `#NUM!`, the plain quotients kept bit for bit over generated terms, and the rule's bounds.
  Each new test is broken once by reverting its part of the fix.
