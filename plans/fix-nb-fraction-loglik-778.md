# fix: GLM's negative binomial log-likelihood keeps its digits at fractional counts below 1 (#778)

## Cause

For 0 < y < 1 the family's term was ln Γ(y + s) − ln Γ(y + 1) − ln Γ(s) beside y ln(αμ/(1 + αμ)) − ln(1 + αμ)/α,
s = 1/α. `logGamma(1)` is not 0 to the last bit, so at a tiny y ln Γ(1 + y) is lost in its rounding (four counts of
1E-20 at α = 1 answered a positive log-likelihood); and with s large ln Γ(y + s) − ln Γ(s) cancels.

## Fix

The whole counts' saddle-point form (#674) with its terms in y kept whole:

ln P = (δ(s + y) − δ(s)) − H − ½ ln(1 + αy) − (ln Γ(1 + y) − y ln y + y),

δ the Stirling remainder of ln n!, H the half deviance. None of the four parts is positive, so their sum cancels
nothing. δ(s + y) − δ(s) is formed as a rise over y: one step δ(z) − δ(z + 1) at a time up to Stirling's series,
each step's two logarithms taken as one, then the series' own rise (`stirlingCorrectionRiseOverB`). The parts that are shares of y are kept over y and
multiplied by y once, so a subnormal y is not rounded to its grid part by part. ln Γ(1 + y) for
y ≤ ¼ comes from its series over y (`logGammaOnePlusOverB`). The new pure module is
`src/engine/functions/nb-fraction-log-term-math.ts`; whole counts and 0 are unchanged.

## Tests

`tests/tools/generate_nb_log_term_reference.py` appends fractional cases (fixed ones from #778, then draws from a
stream of their own, so the earlier cases keep their values) and `test_nbLogTerm.ts` holds every case to
|error| ≤ 1e-13·|expected| + 2·MIN_VALUE: a term below the normal doubles sums four non-positive parts each rounded
to the subnormal grid, so it keeps its sign and is within two of the grid's steps; GLM over four counts of 1E-20 answers four times the single term.
