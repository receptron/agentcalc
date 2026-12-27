# fix: a Poisson fit's log-likelihood keeps its digits at counts far below 1 (#882)

## Cause

`poissonLogTerm` takes the saddle-point form −δ(y) − D(y; μ) − ½ ln(2πy), built for whole counts. For a fraction
y below 1 the Stirling remainder δ(y) grows like −½ ln y and cancels against ½ ln y down to the term's size, so a
count far below 1 loses every digit: `POISSON.REG` and `GLM(…,"poisson",…)` answered a Log-Likelihood and a pseudo R²
of 0. Both links read it: the log link through `countLogTerm` wherever the mean is a normal double, the identity link
through the family directly, and the null model through the same terms.

## Fix

For 0 < y < 1, `poissonLogTerm` answers statsmodels' own form y·(ln μ − ln Γ(1 + y)/y) − μ, ln Γ(1 + y)/y from its
series where y is small. Its parts are y·ln μ, −μ and −ln Γ(1 + y), which cannot cancel to below the term's size for a
count under 1. The form is `poissonLogTermOfLogMean` in `binomialTerm.ts`, which `countLogTerm` already used (from η)
where a mean falls below the normal doubles; that branch now calls it, unchanged. Whole counts and 0 are unchanged.

## Out of scope

`poissonTerm` (the mass, not its log) reads a half-integer for the noncentral t, where the remainder cancels only mildly. The
negative binomial family already has its own fractional form (#778).

## Tests

`tests/tools/generate_poisson_log_term_reference.py` writes mpmath's y ln μ − μ − ln Γ(1 + y) at the generator's precision for
fractional, subnormal and whole counts, and fits found by Newton's method at that precision (#882's table, a row
whose fitted mean is subnormal, the identity link, and counts of mixed size). `test_poissonLogTerm.ts` holds each term,
from the mean and from η, and each fit's Log-Likelihood and pseudo R² from `POISSON.REG` and `GLM`. The issue's
reference took ln Γ(1 + y) at a precision where 1 + y rounds to 1; with the digits to hold it the engine's answer is the
reference.
