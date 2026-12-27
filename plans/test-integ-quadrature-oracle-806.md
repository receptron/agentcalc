# test: INTEG.TEXT's generated check confirms a quadrature miss on pieces (#806)

## Finding

`INTEG_SEED=938086` draws `(1.5)*TANH(1.5*x + 0.5)^6` on [2.82, −2.09]. INTEG.TEXT's antiderivative is right (it matches
the closed form), but `INTEGRATE` over the whole interval misses the integral past the check's agreement, as scipy's
`quad` does, with an error estimate far below its real error: quad misjudges the flat zero of tanh⁶ inside the
interval. The check failed a correct text because its oracle was wrong.

## Fix

- `integralMatches` (tests/engine/symbolicIntegralChecks.ts) still compares F(b) − F(a) with `INTEGRATE` over [a, b]
  first. Where that misses, `confirmedByPieces` decides: the sums of `INTEGRATE` over equal pieces at two counts must
  both agree with F(b) − F(a), and each sum's pieces must not cancel to below what INTEGRATE's tolerance of their sizes
  leaves meaningful. Pieces that cancel answer only their errors, which review showed can match a wrong text at one
  count and at both; there the miss stands, as on main.
- The engine is unchanged: `INTEGRATE` keeps scipy parity.
- Fixed cases in test_symbolicIntegralTangentPower.ts: the seed's body (the right text passes, the text plus a slip
  the size of quad's miss fails); two cancelling hyperbolic bodies whose piecewise sums round to a slipped text's value
  (the slipped texts fail, the right one passes); and `confirmedByPieces` on its own, so the every-count rule and the
  cancellation rule each have a case that goes red without it.

## Checked

- The seed passes; the fixed case fails with the old `integralMatches`.
- The tangent-power suite over a run of other seeds passes.
