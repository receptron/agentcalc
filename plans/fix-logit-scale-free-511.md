# fix: LOGIT's fit does not depend on an x's units (#511)

## Problem

`logitDesign` divided a column by a power of two only near the ends of the double range. Newton's step test
(`settled`) compares each coefficient step with the coefficient's own size or 1, so for x = ±1E12 the first slope
step is already below the threshold while it moves each linear predictor by a large share of a unit: the fit stopped after one
step. LOGIT.PREDICT gave shares off the strata's exact ones, and separated data answered probabilities instead of `#NUM!`.

## Change

- pairScale.ts: `nearOneExponent`, the even exponent of a column's largest magnitude whatever its size.
  `scaleExponent` is rebuilt on the same helper; old and new were compared over generated inputs with no
  difference.
- logitDesign takes the exponent rule as a parameter, defaulting to `scaleExponent`. LOGIT and LOGIT.PREDICT
  pass `nearOneExponent`, so every column is near 1 and the step test reads every coefficient at one scale. The
  existing exponent bookkeeping multiplies coefficients and errors back.

## Scope

GLM's binomial family has the same units dependence. Moving GLM to near-one columns changes which side of the
mean's edge a negative binomial identity fit lands on (test_glm pins `#NUM!` there, which base reaches by
rounding), so GLM is left as it is (#535). POISSON.REG and GLM's Poisson family answer the same in
any units already. TREATMENT.EFFECT and PROPENSITY fit on columns already near 1.

## Tests

tests/engine/test_logitUnits.ts: the issue's strata at scales from 1E-12 to 1E12 (shares and `#NUM!`), and
generated non-separated data whose slope times s and constant match the unscaled fit. Reverting LOGIT to the
default exponent rule turns it red.
