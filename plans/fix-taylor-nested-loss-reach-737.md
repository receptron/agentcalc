# fix: TAYLOR checks only the coefficients of a nested call that a lost argument coefficient reaches (part of #737)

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
  argument coefficient (not `trusted`) or a reached partner coefficient, beside a factor that is not an exact 0.
- An exact 0 is one whose bound is exactly 0 (`isExactZero`), not a plain 0: a plain 0 lost to underflow (`EXP(-800+…)`'s
  start) does not absorb a loss. A lost coefficient with no bound a step can use is absorbed by nothing.
- `nestedCallKept` checks and carries only the reached coefficients; every other one is read through the call's own
  view, as the coefficients before the first loss already were. #796's cancellation zero stays as it is.
- Only the nested reading changes; every other reading, and so every refusal they make, is untouched.

## Out of scope (noted for the follow-ups)

- #852 (a function's own recurrence losing a normal coefficient to an underflowed partner) and #169 (intermediate
  overflow near the largest double) are not touched.
- The other functions' nested routes and a lost argument start stay outstanding on #737, as #921 left them.

## Tests

- `tests/engine/test_taylorNestedLossReach.ts`: `readOf` and `lossReach` in both directions (an exact 0 absorbs, a
  rounded 0 or an unbounded loss does not, nothing lost reaches nothing, an empty series), and a generated property: a
  coefficient not reached is the same plain value whatever the lost coefficients are, for `EXP` and both pairs.
- `tests/engine/test_taylorNestedArguments.ts`: the SIN cancellation is kept again, with two more right answers #921
  refused; the later-index lift `1E300*COS(1E-200*1E-200*x+x^2)` to order 3 stays `#NUM!`.
- Differential against main over #921's generator, extended with cancellations against the call without its lost
  term: no number changes, nothing main answers is refused, and every newly answered formula is right by mpmath and is
  what main answered before #921.
