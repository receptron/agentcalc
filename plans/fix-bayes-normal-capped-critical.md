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
  - the route: the log route wherever the exact level puts t past the cap (`isPastCap`), and wherever the search's own
    measure puts its root past the cap (`isCappedStudentRootPastCap`), so it would answer the cap. On the log route the
    half-width is exp(log critical + (ln β − ln α − ln κ)/2), each shape's log taken apart so a scale that is not a
    normal double (#304) costs no digits;
  - elsewhere nothing: the caller keeps main's capped search and #304's reach, bit for bit.
- `isPastCap` reads the side from the double log where it is further from the cap's log than a window far wider than
  its rounding. Inside the window it works ln(t/cap) in double-double arithmetic from the same asymptote
  (`far-critical-distance-math.ts`, on `ddExp` / `ddLog` in `double-double-log-math.ts`): −ln(1 − level) from its
  series for a small level and from a pair-held log otherwise, ln ν from its binade, the level and ν scaled to ν's
  binade together so no pair leaves the range where its products are exact. The ln Γ rise is still a double, and its
  rounding is the distance's error; a t below the cap by less than an allowance wider than that error counts as past,
  so every t past the cap takes the log route.
- `normalPosterior` asks the rule first and falls back to main's path.

The far-tail asymptote's next term is smaller by about ν/t², so where t is near or past the cap it is exact to far
below a double's rounding; the answer's error is the logs' rounding near the largest exponent.

Deciding from the level rather than from the rounded tail: #301 found (rows 30 and 33 of its ledger) that the rounded
tail (1 − level)/2 can move a tiny-df critical value by a large factor, so the log route uses log1p(−level) both to
decide and to answer. Levels a 15-digit step apart on either side of the cap, nearer it than the double log's rounding,
land on their own sides.

## Scope

- In: `BAYES.NORMAL`'s interval where its critical value, decided from the level, is at or past the search's cap,
  including a level so small that 1 − level rounds to 1, where the search's critical value was 0.
- Out, with the reason:
  - Below the switch the search keeps main's rounded tail (1 − level)/2. At tiny degrees of freedom that rounding moves
    the critical value by more than the log route's error, so near the switch the two sides differ by main's own error
    there. The search's accuracy
    just below the switch is checked only at the sampled degrees of freedom and levels, not as a uniform bound (#318).
    Changing the search's target there changed answers near the median in #301 (its ledger rows 36 to 38), so it is
    left as main has it.
  - The posterior's μn and βn overflowing before the interval (#312), and normalQuantile's accuracy (#311).
  - Other callers of `cappedStudentUpperQuantile` (`POWER.TTEST` and its solvers), whose power cannot use a critical
    value past the cap.

## Limits

- Near the largest double the finite-or-`#NUM!` decision follows the rounded logs. The generator states a first-order
  bound on that rounding term by term (`edge_tolerance_units`: log1p and each ln to a unit, the quotient and every sum
  to half a unit of its own size, the ln Γ rise as measured, the exponential to a unit), asserts every pinned edge
  input lies inside it, and pins inputs just outside it on both sides, including the β = α family with κ near the last
  finite exponential, which must answer by their side. A sweep across degrees of freedom from the smallest doubles up,
  levels putting t near and far past the cap, κ chosen at signed offsets around the threshold within and past the
  bound, and β both free and equal to α, found no wrong decision outside it.
- A t below the cap by less than the distance's allowance may take either route; no fixture case is put there.
- Where the half-width is past the largest double the interval is `#NUM!`, where the cap answered a finite but wrong
  interval.

## Verification

- Every issue formula reproduced on main first, its answer recorded.
- References from mpmath at high precision, inverting the regularized incomplete beta from the exact level, in a
  generator under `tests/tools/`; never hand-edited.
- Old against new over generated priors, data and levels, near the cap and away from it, compared with `Object.is`:
  every changed answer must be on the log route, its t past the cap by the exact level or main's own search answering
  the cap, and each is checked against mpmath's half-width from the exact level (or its overflow, for `#NUM!`).
- Each fixture case carries mpmath's signed distance ln(t/cap). The suite decides the one answer each case must give
  from that side and from the uncapped search on the same equation (its root past the cap or not), never from the
  engine's log or its own predicate.
- Tests: the issue's formulas, #304's formula moved from its cap pin to the true half-width, both sides of the switch
  at a few degrees of freedom, the overflow edge on both sides, the median and the huge-df pins at main's values, and
  the rule in both directions. Each new test is broken once by reverting its part of the fix.
