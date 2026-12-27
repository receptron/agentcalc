# fix: GLM's negative binomial log-likelihood keeps its digits at large counts (#674)

## Problem

`=GLM(A1:A6,B1:B6,"negativebinomial")` with y = 1e14·[1, 2, 1, 3, 4, 5] and x = 1…6 answered Log-Likelihood −202.5 at
every unit of x. The fit's log-likelihood, at the means solved to the score equations at high precision, is
−204.46119305861257.

## Cause

The family's term was y·ln(αμ/(1 + αμ)) − ln(1 + αμ)/α + ln Γ(y + 1/α) − ln Γ(y + 1) − ln Γ(1/α). At counts near 1e14
the ln Γ terms are each near 3e15 and nearly cancel, so the sum is their rounding.

## Fix

`negativeBinomialLogTerm(y, μ, α)` (binomialTerm.ts), for y = 0 and whole y ≥ 1. R's `dnbinom_mu` writes the mass as
s/(y + s) times the binomial term b(s; y + s, s/(s + μ)), s = 1/α. In Loader's saddle-point form that term's two
deviances sum to the negative binomial's half deviance, so the log mass is
δ(y + s) − δ(s) − δ(y) − D(y; μ, α) − ½ ln(2π) − ½ ln(sy/(y + s)) − ln((y + s)/s), with δ the Stirling remainder and
D the half deviance `negativeBinomialHalfDeviance` already computes from y, μ and α. No count is rebuilt from a
rounded share and nothing cancels. ln((y + s)/s) is ln(1 + αy), formed from α, so it is kept where s passes the
largest double; the logarithms are taken apart where αy or αμ does. A zero count's
term is −ln(1 + αμ)/α, which is −μ where αμ underflows. The family's `logLikelihood` calls it; the pseudo r² follows.

A fractional count strictly between 0 and 1 keeps the formula above, unchanged: it loses digits there too, for other
reasons (ln Γ near 1, and ln Γ(y + s) − ln Γ(s) for s large), filed as #778.

## Verification

- `test_nbLogTerm.ts`: the family's term against mpmath at 400 digits (generate_nb_log_term_reference.py), relative,
  with no absolute floor: counts near 1e14 and up to 1e300, counts at their mean with α tiny, α from below the largest
  double's reciprocal to near the largest (with 1/α past the largest and αy near 1), zero counts with means far
  below 1. Red on the old formula, and red with the
  zero count's underflow branch removed. GLM on four counts of 1 at α = 1E-309 gives the Poisson's −4.
- `test_nbDeviance.ts`: GLM's log-likelihood at #623's counts, at three units of x, against the fit solved at high
  precision (generate_nb_deviance_reference.py now also records it; its deviance fixtures are byte-identical). Red on
  the old formula.
