# test: INTEG.TEXT's generated check confirms a quadrature miss on pieces (#806)

## Finding

`INTEG_SEED=938086` draws `(1.5)*TANH(1.5*x + 0.5)^6` on [2.82, −2.09]. INTEG.TEXT's antiderivative is right (it matches
the closed form), but `INTEGRATE` over the whole interval misses the integral past the check's agreement, as scipy's
`quad` does, with an error estimate far below its real error: quad misjudges the flat zero of tanh⁶ inside the
interval. The check failed a correct text because its oracle was wrong.

## Fix

- `integralMatches` (tests/engine/symbolicIntegralChecks.ts) still compares F(b) − F(a) with `INTEGRATE` over [a, b]
  first. Where that misses, it compares again with `INTEGRATE` summed over equal pieces of [a, b] at two piece counts,
  and passes only if both sums agree. One count alone is not enough: an odd body's pieces can round alike to a wrong
  text's slip (found in review), and two counts rarely round alike.
- The engine is unchanged: `INTEGRATE` keeps scipy parity.
- A fixed case in test_symbolicIntegralTangentPower.ts pins the seed's body both ways: the right text passes, and the
  text plus a slip the size of quad's miss fails. A second fixed case is a cancelling hyperbolic body whose four-piece
  sum rounds to a slipped text's value; the slipped text must fail.

## Checked

- The seed passes; the fixed case fails with the old `integralMatches`.
- The tangent-power suite over a run of other seeds passes.
