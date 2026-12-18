# Fix: the incomplete beta takes the wrong tail beside a far larger shape (#288, #193)

## Symptom

`=BAYES.ABTEST(0,1E20,0,1E22,0.5,1)` answered 0.438 against the Gamma(1/2) limit 2·atan(0.1)/π, and the arms swapped
did not answer its complement. `regularizedBetaFromLogs(ln(1 − x), ln x, 1E22, 0.5)` at x = 1E-20 answered 1, where
the tail is about 2E-45.

## The same cause: #193

Where 1 − x is too small for x to hold, x rounds to 1, and a point below the turn went past it the same way: the
answer left [0, 1] (`regularizedBetaFromLogs(ln(1 − 4E-19), ln 4E-19, 1E20, 1)` was −2.096). BINOM.DIST's tests held
three such sheet cases at `#NUM!`; they now answer the binomial sums.

## Cause

`regularizedBetaFromLogs` chose its tail by `x < turn`, with x = exp(ln x) and the turning point (a + 1)/(a + b + 2).
With a far larger than b, both are within a double's spacing of 1 and compare equal, so a point well below the turn
was taken as past it, and the answer was one minus the wrong tail.

## Fix

`isBelowTurn` (special-functions.ts) reads the side from 1 − x against 1 − turn where the turn lies within √ε of 1
(`REFLECTED_TURN_LIMIT`). Both keep their significant digits there, where x and turn have lost them: 1 − x from
ln(1 − x), and 1 − turn as the reflected turning point (b + 1)/(a + b + 2). Elsewhere it compares x and the turn as
before: near ½ the reflected values round as coarsely as x does, and reading them there lost a lower tail's digits
(review round 2). A NaN 1 − x also compares x and the turn. A NaN x is still never below the turn, and the small-shape route's "not past" test
keeps reading a NaN x as not past.

## Verification

- Pins: the upper tail above (mpmath), the Gamma(1/2) limit and its complement through BAYES.ABTEST, and equal arms
  at 1/2 (tests/engine/test_betaWrongTail.ts). Each of these fails on main, though the swapped arms alone already answered
  their value there. The near-½ tie pin passes on main; it guards the reflection's limit. Reference values from `uv run tests/tools/generate_beta_wrong_tail_reference.py`.
- Property: I_x(a, b) + I_(1−x)(b, a) = 1 beside a shape far larger than the other, over drawn shapes.
- Differential against main over drawn shapes and points near both turns, scored against mpmath on a sample of the
  answers that changed: near the turn both agree with mpmath; beside a far larger shape the fix is right where main
  took the wrong tail, and in the sample no change moved an answer further from mpmath than the test tolerances. Answers
  that looked wrong on both sides beside a tiny second shape were a reference error: mpmath, given the same doubles,
  agrees with the fix.
- #193's three cases: x^a = e^(−40), and 0 twice, as mpmath gives.
