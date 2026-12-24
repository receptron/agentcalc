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
rounding), so GLM is left as it is (#535). POISSON.REG, GLM's other families, MNLOGIT, ORDLOGIT and COXPH share the
step test and also move with an x's units (#545). TREATMENT.EFFECT and PROPENSITY fit on columns already near 1.

## Prediction

A new x is multiplied by its coefficient with the column's power of two applied to whichever factor keeps the
product a double (`scaledTerm`), so a flat fit predicts the same at any finite new x. Where the direct scaling of x
stays a normal double the product is computed as before; a differential of old and new over generated inputs agreed
there, and elsewhere the new term is the exact product rounded once.

## Tests

tests/engine/test_logitUnits.ts:
- The issue's strata at scales from small to large: LOGIT.PREDICT's shares and `#NUM!`, and LOGIT's slope and
  standard error times s against their closed forms, and `#NUM!` for separated data.
- A flat fit predicts its probability at any finite new x.
- Generated non-separated data whose slope times s and constant match the unscaled fit.
- `scaledTerm` against the exact product over generated inputs, with a printed seed.
- Reverting the column rule turns the strata tests red; reverting the prediction term turns the flat-fit test red.
