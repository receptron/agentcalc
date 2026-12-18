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
  - the route: the log route wherever the log is past the cap's by more than a margin wider than its own rounding;
    within that margin where (1 − level)/2 rounded to ½, so the search cannot read the level; and wherever the search's
    own measure puts its root past the cap (`isCappedStudentRootPastCap`), so it would answer the cap. On the log
    route the half-width is exp(log critical + (ln β − ln α − ln κ)/2), each shape's log taken apart so a scale that is
    not a normal double (#304) costs no digits;
  - elsewhere nothing: the caller keeps main's capped search and #304's reach, bit for bit.
- `normalPosterior` asks the rule first and falls back to main's path.

Within the margin the log cannot tell which side of the cap t is on, so there the search's own verdict decides: an
answer below the cap is then main's by construction, and a search that would answer the cap never does.

The far-tail asymptote's next term is smaller by about ν/t², so where t is past the cap it is exact to far below a
double's rounding; the answer's error is the logs' rounding near the largest exponent.

Deciding from the level rather than from the rounded tail: #301 found (rows 30 and 33 of its ledger) that the rounded
tail (1 − level)/2 can move a tiny-df critical value by a large factor, so the log route uses log1p(−level) both to
decide outside the margin and to answer. Where the rounded tail moves t across the cap from further than the margin,
the level decides; within it, the search.

## Scope

- In: `BAYES.NORMAL`'s interval where its critical value, decided from the level, is at or past the search's cap,
  including a level so small that 1 − level rounds to 1, where the search's critical value was 0.
- Out, with the reason:
  - Below the switch the search keeps main's rounded tail (1 − level)/2. At tiny degrees of freedom that rounding moves
    the critical value by more than the log route's error, so near the switch the two sides differ by main's own error
    there, and within the margin, where the search decides, its answer carries that error too. The search's accuracy
    just below the switch is checked only at the sampled degrees of freedom and levels, not as a uniform bound (#318).
    Changing the search's target there changed answers near the median in #301 (its ledger rows 36 to 38), so it is
    left as main has it.
  - The posterior's μn and βn overflowing before the interval (#312), and normalQuantile's accuracy (#311).
  - Other callers of `cappedStudentUpperQuantile` (`POWER.TTEST` and its solvers), whose power cannot use a critical
    value past the cap.

## Limits

- Near the largest double the finite-or-`#NUM!` decision follows the rounded logs, and the band where it can go either
  way grows with the logs' size: it is stated in units in the last place of the largest double per unit of
  |ln t| + (|ln β| + |ln α| + |ln κ|)/2, each log rounding to half a unit of its own magnitude. A sweep across degrees of
  freedom, levels, κ and β up to the largest feasible logs measured the band against that; the generator states the
  bound, asserts every pinned edge input lies inside it, and pins inputs just outside it on both sides, which must
  answer by their side.
- Where the half-width is past the largest double the interval is `#NUM!`, where the cap answered a finite but wrong
  interval.

## Verification

- Every issue formula reproduced on main first, its answer recorded.
- References from mpmath at high precision, inverting the regularized incomplete beta from the exact level, in a
  generator under `tests/tools/`; never hand-edited.
- Old against new over generated priors and levels, compared with `Object.is`; each changed answer is classified by
  mpmath's critical value from the exact level, not by the engine's log: it must be past the cap, within the margin of
  it where 1 − level rounds to 1, or one where main's own search answered the cap; each is checked against mpmath.
- The suite decides what each fixture case may answer from mpmath's place of t (past, near or below the cap) and from
  main's own capped answer, never from the engine's log.
- Tests: the issue's formulas, #304's formula moved from its cap pin to the true half-width, both sides of the switch
  at a few degrees of freedom, the overflow edge on both sides, the median and the huge-df pins at main's values, and
  the rule in both directions. Each new test is broken once by reverting its part of the fix.
