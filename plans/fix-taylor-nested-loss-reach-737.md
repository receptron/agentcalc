# fix: TAYLOR carries only the coefficients of a nested call that a lost argument coefficient reaches (part of #737)

## Problem

The nested reading (#921) works `EXP`, `SIN`, `COS`, `SINH` and `COSH` again on their argument's bounds and checks every
output coefficient from the argument's first lost coefficient on (`affectedBy`'s prefix). A coefficient whose step
reads the loss only beside an exact 0 is carried with the recurrence's rounding anyway, so a later exact cancellation is
refused: `=TAYLOR(LAMBDA(x,SIN(2^-1023*x+x^2)*6-6*x^2),0,2)` answers `#NUM!` where the answer is 0, 6·2^−1023, 0. The
x² coefficient is (a₁·c₁ + 2a₂·c₀)/2, and c₁ = a₁·s₀ is exactly 0.

## Design (owner's decision: the per-coefficient step left outstanding by #921)

- Each nested rule returns its bounded recurrence as series and partners: `EXP` reads its own earlier coefficients,
  the sine of a pair reads the cosine and the cosine the sine. Every step is a sum of terms w·a_j·g_{k−j}, j ≥ 1.
- `lossReach` marks, per coefficient of each series, whether a term reads a loss with #618's `termReadsLoss`: a lost
  argument coefficient (not `trusted`), or a partner coefficient that is reached, unbounded or lies wholly below the
  normal doubles (`partnerLost`: the plain recurrence lost it, Codex round 2), beside a factor that is not an exact 0;
  or a step whose doubles lost bits below the normal numbers in a product or the quotient by k (`plainStepLoses`, as
  `inexactBelowNormal` judges it, Codex round 3), worked from the plain series each rule carries.
- An exact 0 is one whose bound is exactly 0 (`isExactZero`), not a plain 0: a plain 0 lost to underflow (`EXP(-800+…)`'s
  start) does not absorb a loss. A lost coefficient with no bound a step can use is absorbed by nothing.
- Two nested readings (Codex round 1 and its follow-ups). Both check every coefficient from the first loss on against
  the nested bound (#921's prefix).
  - #921's reading (generation ten) still carries all of them through their bound, but now vetoes only at nested calls
    (`vetoesOnlyAtNestedCalls`): its carried widths of coefficients no loss reaches refuse right answers at later rational
    steps (the SIN cancellation), but they also put an outer call on the nested route, whose own check catches its own
    partner underflow (#852): `SIN(1E-170*x^2+1E100*x^3+(COS(1E-200*1E-200*x^5+x^3)-1))` to order 7 stays `#NUM!`.
  - A new reading (generation eleven, route names `reachedRouteName`) reads each nested call's argument through
    generation ten's view (`routedViewOf`, Codex round 4), so the calls it routes and where their checks start never
    narrow, and carries a coefficient through its bound only where
    the loss reaches it or its check failed (`2^40*SIN(1E-170*x^2+1E100*x^3+1E-200*1E-200*x^5)` to order 7 stays
    `#NUM!`); every other takes the call's own bound, its exact plain value, and this reading vetoes everywhere.
  - So a later rational step's refusal is the new reading's; a nested call's check refusal is either reading's.
- A coefficient the loss does not reach keeps the call's own normal-range rounding, which a later cancellation can lift
  exactly as it does for the call without the loss (`2^60*(SIN(1E-200*1E-200*x^2+0.1*x^3)-0.1*x^3)` answers what
  `2^60*(SIN(0.1*x^3)-0.1*x^3)` answers, as before #921). Guarding normal rounding is no reading's contract (Codex
  accepted).
- Generations one to nine are untouched, so every refusal they make stays.

## Out of scope (noted for the follow-ups)

- #852 (a function's own recurrence losing a normal coefficient to an underflowed partner) and #169 (intermediate
  overflow near the largest double) are not touched.
- The other functions' nested routes and a lost argument start stay outstanding on #737, as #921 left them.

## Tests

- `tests/engine/test_taylorNestedLossReach.ts`: `readOf` and `lossReach` in both directions (an exact 0 absorbs, a
  rounded 0 or an unbounded loss does not, nothing lost reaches nothing, an empty series), and a generated property: a
  coefficient not reached is the same plain value whatever the lost coefficients are, for `EXP` and both pairs.
- `tests/engine/test_taylorNestedArguments.ts`: the SIN cancellation is kept again, with two more right answers #921
  refused; #852's partner underflow past the loss is still refused; an unreached coefficient answers as the call without
  the loss; the later-index lift `1E300*COS(1E-200*1E-200*x+x^2)` to order 3 stays `#NUM!`.
- Differential against main over #921's generator, extended with cancellations against the call without its lost
  term: no number changes, nothing main answers is refused, and every newly answered formula is right by mpmath and is
  what main answered before #921.
