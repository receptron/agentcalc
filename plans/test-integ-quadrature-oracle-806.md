# test: INTEG.TEXT's generated check confirms a quadrature miss on pieces (#806)

## Finding

`INTEG_SEED=938086` draws `(1.5)*TANH(1.5*x + 0.5)^6` on [2.82, −2.09]. INTEG.TEXT's antiderivative is right (it matches
the closed form), but `INTEGRATE` over the whole interval misses the integral past the check's agreement, as scipy's
`quad` does, with an error estimate far below its real error: quad misjudges the flat zero of tanh⁶ inside the
interval. The check failed a correct text because its oracle was wrong.

## Fix

- `integralMatches` (tests/engine/symbolicIntegralChecks.ts) still compares F(b) − F(a) with `INTEGRATE` over [a, b]
  first. Where that misses, `confirmedByPieces` decides, and confirms only what it permits: the sums of `INTEGRATE` at a
  tighter tolerance over equal pieces at two counts must both agree with F(b) − F(a) to within the agreement less that
  sum's error budget (the tolerance of each piece, absolute or relative, added up). Pieces that cancel to their errors
  carry a budget past the agreement and confirm nothing; there the miss stands, as on main.
- Review found a rescue at one count, then at both counts through cancelling pieces, then a guard that refused a
  correct text: the third finding on the rule turned it into this statement of what may confirm a miss.
- The engine is unchanged: `INTEGRATE` keeps scipy parity.
- Fixed cases in test_symbolicIntegralTangentPower.ts: the seed's body (the right text passes, the text plus a slip
  the size of quad's miss fails); a three-term tangent-power body whose pieces' sizes add to several times their sum
  (the right text passes); two cancelling hyperbolic bodies whose piecewise sums round to a slipped text's value (the
  slipped texts fail); and `confirmedByPieces` on its own, so the every-count rule and the budget rule each have a case
  that goes red without it. The pieces' formulas, sum and budget are pure helpers pinned exactly, and the decision is
  pinned either side of its cutoffs.

## Left out

- A wrong text can still pass where it differs from the integral only by a dip narrower than the pieces, sitting at an
  edge they share (a slope far past the generators' range). The rule permits that; the generators do not reach it.

## Checked

- The seed passes; the fixed case fails with the old `integralMatches`.
- The tangent-power suite over a run of other seeds passes.
