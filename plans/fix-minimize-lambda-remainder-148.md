# fix: what #566 left open on MINIMIZE's LAMBDA rows (#148)

## Goal

Settle each item #566 left open on #148, as decided with Codex (#148, issuecomment-8038780263): fix what has a
scipy-faithful fix, document the rest as departures.

## Decisions

- Retries and growth (I1): fix by pinning. Unit tests build subproblems whose augmented solve loses its denominator
  until exactly the fifth retry, and one only a sixth would resolve (refused, status 4); the multiplier carries the
  last weight's curvature, so the growth factor is pinned too. The interior step's progress gate is pinned by a share
  that underflows a tiny row's value.
- `0.0001*p` with `1E-10*(1-p^2)` (I2): fix the arithmetic. Where the augmented solve holds δ's upper side with δ short
  of 1, c − c·δ has cancelled; the same solve is taken over h = 1 − δ (`shareInput`), mapped back. The answer is the
  exact first step; scipy's status 8 stays a documented departure (Kraft's absolute tests, the row within tolerance).
- Slope 23 (I3): accept; documented already.
- Row scales 1E-6 and 1E-8 (I4): the corrected first step matches scipy's; MINIMIZE then meets the row and Kraft's
  absolute tests stop it short of the minimum. Documented with the example. `0.0003*p` at those scales was `#N/A`
  from the infeasible-stall rule. The rule is now stated as what is permitted (review round 1 found contradicting
  rows, a redundant row and failed trials each misread by a multiplier test): a LAMBDA stall is `#NUM!` only where no
  trial failed, every linear row is met, and the augmented solve without f lowers some missed LAMBDA row by more than
  its terms' differencing error (`rowsApproachable`), so f, not the rows, stopped it; otherwise `#N/A`, as before (a
  missed equality beside a met linear twin moves only through that error; partial progress on a missed linear row
  proves nothing about meeting them all, so it keeps `#N/A`, a documented limit where the rows meet far off).
- FLAT_ROW (I5): accept the exact face (scipy moves only through its rounding); the three overrides and the two
  tests of the same class become `#NUM!` under the I4 rule.

## Verification

- Affected suites; mutations of the retries, growth, progress gate, share-coordinate solve and the stall rule each turn
  a test red.
- Linear-only results: old and new `constrainedMinimum` side by side over generated linear-only problems (the #566
  harness), whole results compared.
- Fixture regenerated on the x86_64 Accelerate build: only the three FLAT_ROW errors and reasons change.
