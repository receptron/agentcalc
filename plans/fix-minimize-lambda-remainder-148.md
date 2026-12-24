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
  absolute tests stop it short of the minimum. Documented with the example.
- Error class of a stall short of LAMBDA rows (I4/I5): the consult proposed `#NUM!` where f, not the rows, stops the
  search. Review found a counterexample to each of the successive rules (multiplier pressure, an f-free
  solve's progress, the same with linear rows met): at the stall point a row the box or another row blocks after
  partial progress looks alike whether the rows contradict or f stopped the search, and one linearisation cannot
  decide global infeasibility. With Codex's agreement, the scope is narrowed to zero: every such stall stays
  `#N/A`, as before, documented as "could not approach the rows from where it stopped", not proof that none meets them.
- FLAT_ROW (I5): accept the exact face (scipy moves only through its rounding); the overrides stay `#N/A`.

## Verification

- Affected suites; mutations of the retries, growth, progress gate and share-coordinate solve each turn a test red.
- Linear-only results: old and new `constrainedMinimum` side by side over generated linear-only problems (the #566
  harness), whole results compared.
- The reference generator and fixture are unchanged from main.
