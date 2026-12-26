# fix: GLM's negative binomial log-likelihood keeps its digits at large counts (#674)

## Problem

`=GLM(A1:A6,B1:B6,"negativebinomial")` with y = 1e14·[1, 2, 1, 3, 4, 5] and x = 1…6 answered Log-Likelihood −202.5 at
every unit of x. The fit's log-likelihood, at the means solved to the score equations at high precision, is
−204.46119305861257.

## Cause

The family's term was y·ln(αμ/(1 + αμ)) − ln(1 + αμ)/α + ln Γ(y + 1/α) − ln Γ(y + 1) − ln Γ(1/α). At counts near 1e14
the ln Γ terms are each near 3e15 and nearly cancel, so the sum is their rounding.

## Fix

`negativeBinomialLogTerm` (binomialTerm.ts): the mass is s/(f + s) times the binomial term of s successes in f + s
trials, s = 1/α, f = y, p = 1/(1 + αμ), as R's `dnbinom` forms it, and its log is taken from the saddle-point form
`binomialLogTerm` already uses, whose exponents do not cancel. Where f + s does not hold both exactly, the term is
formed from its two sides, as `negativeBinomialPmf` does (`binomialLogTermOfSides`, sharing `sidesExponent` with
`binomialTermOfSides`). The family's `logLikelihood` calls it. The pseudo r², built on the log-likelihood, follows.

## Verification

- `test_nbLogTerm.ts`: the family's term against mpmath at 400 digits (generate_nb_log_term_reference.py): counts
  near 1e14 and up to 1e300, small counts, α from 1e−8 to 1e8, means near and far from their counts. Red on the old
  formula.
- `test_nbDeviance.ts`: GLM's log-likelihood at #623's counts, at three units of x, against the fit solved at high
  precision (generate_nb_deviance_reference.py now also records the fit's log-likelihood; its deviance fixtures are
  byte-identical). Red on the old formula.
- `binomialTermOfSides` after the split: old and new identical over generated inputs (run, not committed).
