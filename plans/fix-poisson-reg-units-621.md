# fix: POISSON.REG's fit in any units of x (#621)

## Problem

POISSON.REG had its own IRLS, on x in its own units and stopped on the coefficients' steps. A column in large units
stopped early with a different slope, and data whose slope runs to −∞ settled to a finite one in large units. #610
tried four repairs inside that loop and each lost a case main fits; #668's first round (stopping on the linear
predictor) accepted an unconverged slope along a near-collinear direction and lost a fit at unit x.

## Fix

POISSON.REG is GLM's Poisson log fit (`fitGlm`, one model built by `glmModel` for both), on every x at a power of
two near 1 as GLM, LOGIT and MNLOGIT work them. GLM already steps from exactly summed scores and settles on the
predictors, so it is unit-free; what it lacked were POISSON.REG's ranges. A model flag, `countRange`, set only for
Poisson with the log link, gives it:

- the weight μ itself and g′·value as value/μ, so neither (1/μ)² nor 1/μ passes the doubles for a mean near the
  smallest double;
- a last weight scaling that raises the weights toward the top of the range, so the information's inverse of such a
  mean stays finite;
- POISSON.REG's step budget, and a move halved as often as a double can be, so a fit far from its counts climbs to
  the range instead of failing;
- without a constant column, a first step outside the range halved back toward coefficients of 0 (means of 1);
- equal counts through a constant column answered exactly, where IRLS's rounding is many standard errors.

POISSON.REG keeps its own summary rows (Pearson χ² divided before it is squared, no Scale row).

## Not covered

A slope whose true value is near 0 under huge counts still carries IRLS's rounding, which can be many standard
errors; only the all-equal case is exact.

## Verification

- `tests/engine/test_poissonUnits.ts`: #511's strata and generated tables scale with x's units and match GLM's
  Poisson coefficient rows; separation is `#NUM!` at every unit; #610's tiny count (POISSON.REG and GLM), two groups
  at small and huge counts and equal huge counts answer their closed forms. Every test is red on main.
- Differentials against main, run in the review: every other GLM family and link answers byte for byte as before over
  generated tables; POISSON.REG over generated tables gains and loses no fit and moves only where main's answer
  depended on the units.
