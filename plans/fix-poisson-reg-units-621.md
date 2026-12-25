# fix: POISSON.REG's fit in any units of x (#621)

## Problem

POISSON.REG's IRLS stopped when a step moved no coefficient by more than a share of its size, or of 1. A small
coefficient (x in large units) is held to an absolute bar, so the stop, and with it the slope, depends on x's units.
Separation in large units settles to a finite slope where the same data in unit x is `#NUM!`.

## Fix

Stop IRLS on the linear predictor η = Xβ instead: a step settles when it moves no row's η by more than the same share
of η (or of 1). η does not depend on x's units, so the stop does not either. The working design, the start, the
identification check and every other step are unchanged.

## Why not the #610 attempts

#610 tried rescaling x near 1, a common power of two, a fallback, and per-column equilibration; each lost a case main
fits (a count near the smallest double, two columns of different sizes, equal huge counts). This change leaves the
working numerics alone and only moves the stop, so those cases answer exactly as on main.

## Verification

- `tests/engine/test_unitFreeFits.ts`: the strata and a two-column table, with and without a constant, scale only
  with x's units; separation is `#NUM!` at every unit; the near-smallest-double counts still fit. The first two are red
  on main.
- Differential against main over generated count tables, each at several units: no fit gained or lost; fits change
  only where main's answer depended on the units.
