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
- MNLOGIT / ORDLOGIT: `designOf` scales each x column and records the exponents on `ClassDesign`. The summaries answer
  through `testedRowInUnits` (z, p and the interval in the fit's units, then each dimensional cell converted alone);
  MNLOGIT's `coef` part through `inColumnUnits`; ORDLOGIT's thresholds carry no x and stay as fitted.
- MNLOGIT.PREDICT and COXPH.PREDICT form each x·β with `scaledLinear`: one rounded product of the raw point and the
  coefficient at the column's power, so a far point on a slope of 0 predicts as any other. MNLOGIT's shares are
  e^(η − max) over their sum; a single class past the doubles upward (+∞) takes 1, several are `#NUM!`.
- COXPH: the covariates are scaled before the fit by powers set from the subjects in some event's risk set
  (`subjectsAtRisk`), so a subject censored before every event does not set them; centring and strata are unchanged.
  The summary converts each cell alone, and the ratio bounds are exponentiated before they are checked.
- `inColumnUnits` lives in `pairScale.ts` beside `nearOneExponent`.

## Tests

`tests/engine/test_unitFreeFits.ts`: each function's coefficients, errors, z, p and interval at independent x scales
(small, large, fractional, negative) against the unit fit; the strata's ln 2; COXPH's separation as `#NUM!` at every
scale; MNLOGIT.PREDICT and COXPH.PREDICT at points in the same units; cells at the edge of the doubles; and subjects
outside every risk set. `tests/engine/test_cox.ts` covers `subjectsAtRisk`. The issue's cases fail on main;
removing each scaling or unscaling turns a test red.

## Review outcome: POISSON.REG left out

Working POISSON.REG's x near 1 fixed #545's case, but lost fits main makes for counts near the smallest double. Each follow-up lost something else: one system exponent, a fallback that accepted separation, and per-column √μ equilibration that lost ordinary two-column fits. POISSON.REG therefore keeps main's numerics. The attempts and reproducers are in #621. The shared LOGIT/POISSON.REG change kept here is the order of inference: z, p and the interval are found in the fit's units and each cell is converted alone.
