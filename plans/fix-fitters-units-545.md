# fix: MNLOGIT, ORDLOGIT and COXPH in any units of x (#545)

## Problem

MNLOGIT, ORDLOGIT and COXPH (and POISSON.REG without a constant, now #621) fit the x columns as given. A column far from 1 puts the
optimiser's steps and its convergence tests at that column's scale, so the same data in other units answers a
different fit: #511's strata at x = ±1E12 give MNLOGIT and ORDLOGIT a slope of 2/3 rather than ln 2 (per unit), and
COXPH fits a covariate that separates the events when it is large enough, where it is `#NUM!` otherwise.

## Approach

As `LOGIT` and GLM already do, work every x column at a power of two near 1 (`nearOneExponent`) and undo the power on
the way out, an exact step:

- POISSON.REG: left on main's numerics after review (see the end of this plan, and #621).
- MNLOGIT / ORDLOGIT: `designOf` scales each x column and records the exponents on `ClassDesign`; the summaries and
  MNLOGIT's `coef` part answer each coefficient and error through `inColumnUnits`; ORDLOGIT's thresholds carry no x and
  stay as fitted; MNLOGIT.PREDICT scales each new point by the same powers.
- COXPH: the subjects' covariates are scaled before the fit (centring and strata are unchanged), the summary unscales
  each coefficient and error, and COXPH.PREDICT scales the new points, so hazard ratios and survival are unchanged.
- `inColumnUnits` lives in `pairScale.ts` beside `nearOneExponent`.

## Tests

`tests/engine/test_unitFreeFits.ts`: each function's coefficients and errors at x scaled by small, large, fractional
and negative factors against the unit fit, the strata's ln 2, COXPH's separation as `#NUM!` at every scale, and
MNLOGIT.PREDICT / COXPH.PREDICT (hazard ratio and survival) at points in the same units. The issue's cases fail on
main; removing each scaling or unscaling turns a test red.

## Review outcome: POISSON.REG left out

Working POISSON.REG's x near 1 fixed #545's case, but lost fits main makes for counts near the smallest double. Each follow-up lost something else: one system exponent, a fallback that accepted separation, and per-column √μ equilibration that lost ordinary two-column fits. POISSON.REG therefore keeps main's numerics. The attempts and reproducers are in #621. The shared LOGIT/POISSON.REG change kept here is the order of inference: z, p and the interval are found in the fit's units and each cell is converted alone.
