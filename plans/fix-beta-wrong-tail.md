# Fix: the incomplete beta takes the wrong tail beside a far larger shape (#288)

## Symptom

`=BAYES.ABTEST(0,1E20,0,1E22,0.5,1)` answered 0.438 against the Gamma(1/2) limit 2·atan(0.1)/π, and the arms swapped
did not answer its complement. `regularizedBetaFromLogs(ln(1 − x), ln x, 1E22, 0.5)` at x = 1E-20 answered 1, where
the tail is about 2E-45.

## Cause

`regularizedBetaFromLogs` chose its tail by `x < turn`, with x = exp(ln x) and the turning point (a + 1)/(a + b + 2).
With a far larger than b, both are within a double's spacing of 1 and compare equal, so a point well below the turn
was taken as past it, and the answer was one minus the wrong tail.

## Fix

`isBelowTurn` (special-functions.ts) reads the side from 1 − x against 1 − turn where the turn is past ½. Both are
exact there: 1 − x from ln(1 − x), and 1 − turn as the reflected turning point (b + 1)/(a + b + 2). At or below ½ it
compares x and the turn as before. A NaN x is still never below the turn, and the small-shape route's "not past" test
keeps reading a NaN x as not past.

## Verification

- Pins: the upper tail above (mpmath), the Gamma(1/2) limit and its complement through BAYES.ABTEST, and equal arms
  at 1/2 (tests/engine/test_betaWrongTail.ts). Each fails on main.
- Property: I_x(a, b) + I_(1−x)(b, a) = 1 beside a shape far larger than the other, over drawn shapes.
- Differential against main over drawn shapes and points near both turns: every answer that changed agrees with
  mpmath, as main's did, except where main took the wrong tail.
