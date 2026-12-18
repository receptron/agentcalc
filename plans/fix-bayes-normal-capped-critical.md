# Fix: BAYES.NORMAL's interval is capped where its t critical value passes the largest double (#306)

## Problem

`normalPosterior` takes its t critical value from `cappedStudentUpperQuantile((1 − level)/2, 2αn)`, whose bracket
stops doubling below the largest double. Where the true critical value is at or past that cap, the search answers the
cap, and the interval's half-width is the cap times the scale √(βn/(αn·κn)) rather than the true half-width. The true
half-width can still be a finite double, because the scale is tiny: #304's own formula
`=BAYES.NORMAL(A1:A2,0,1E100,0.002,1E-300,0.95)` is one, and its test marks the cap for this issue to remove.

## Fix

- A pure rule in `src/engine/functions/normal-posterior-far-reach-math.ts`:
  - the log of the critical value from the level, through the far-tail asymptote `logFarQuantile` that
    `student-reach-math.ts` already holds, with the two-sided tail's log taken as log1p(−level), so a tiny level keeps
    the digits that (1 − level) would round away;
  - the route decided from that log: past the log of the cap the search stops at, the half-width is
    exp(log critical + (ln β − ln α − ln κ)/2), each shape's log taken apart so a scale that is not a normal double
    (#304) costs no digits;
  - elsewhere nothing: the caller keeps main's capped search and #304's reach, bit for bit.
- `normalPosterior` asks the rule first and falls back to main's path.

The far-tail asymptote's next term is smaller by about ν/t², so where t is past the cap it is exact to far below a
double's rounding; the answer's error is the logs' rounding near the largest exponent.

Deciding from the level rather than from the rounded tail: #301 found (rows 30 and 33 of its ledger) that the rounded
tail (1 − level)/2 can move a tiny-df critical value by a large factor, so the route uses log1p(−level) both to decide
and to answer.

## Scope

- In: `BAYES.NORMAL`'s interval where its critical value, decided from the level, is at or past the search's cap,
  including a level so small that 1 − level rounds to 1, where the search's critical value was 0.
- Out, with the reason:
  - Below the switch the search keeps main's rounded tail (1 − level)/2. At tiny degrees of freedom that rounding moves
    the critical value by more than the log route's error, so near the switch the two sides differ by main's own error
    there, and a search answer just below the switch can still be the cap. Changing the search's target there changed
    answers near the median in #301 (its ledger rows 36 to 38), so it is left as main has it.
  - The posterior's μn and βn overflowing before the interval (#312), and normalQuantile's accuracy (#311).
  - Other callers of `cappedStudentUpperQuantile` (`POWER.TTEST` and its solvers), whose power cannot use a critical
    value past the cap.

## Limits

- Near the largest double the finite-or-`#NUM!` decision follows the rounded logs: a half-width within the logs'
  rounding of the overflow threshold can answer a finite value near the largest double where it overflows, or `#NUM!`
  where it does not. Generated inputs near the threshold measure the band; the generator asserts each pinned edge
  input lies within its tolerance constant.
- Where the half-width is past the largest double the interval is `#NUM!`, where the cap answered a finite but wrong
  interval.

## Verification

- Every issue formula reproduced on main first, its answer recorded.
- References from mpmath at high precision, inverting the regularized incomplete beta from the exact level, in a
  generator under `tests/tools/`; never hand-edited.
- Old against new over generated priors and levels, compared with `Object.is`; every changed answer must be one where
  main's critical value was at the cap, or one whose 1 − level rounds to 1 (main's tail ½, its critical value 0, a
  zero-width interval) while the level puts the critical value past the cap; each is checked against mpmath.
- Tests: the issue's formulas, #304's formula moved from its cap pin to the true half-width, both sides of the switch
  at a few degrees of freedom, the overflow edge on both sides, the median and the huge-df pins at main's values, and
  the rule in both directions. Each new test is broken once by reverting its part of the fix.
