# fix: HAMILTON.FILTER's residual projection keeps a tiny trend's fit (#494)

## Problem

`refinedProjection` refines the first projection by projecting `targets − first`, each difference rounded. Beside large
targets that rounding is far larger than a tiny fitted mean, so the correction moved an accurate first fit
(`hamiltonFilter([0,0,0,0,1,56·2⁻⁵⁶,−1,0], 4, 1)`).

## Fix

- Form each residual with `twoSum`: its rounded value and the exact rounding error.
- Project the residual with weights `exactDot([...direction, ...direction], [...rounded, ...errors])`, so the weight is
  the exact residual's, rounded once.

## Verification

- Constant designs (every lag reads one constant lead), generated: the trend is within half a unit in the last place of
  the exact mean on the new code; main misses by many units. Pinned in `tests/engine/test_hamiltonFilter.ts`.
- General full-rank designs, generated, old and new against an exact rational least-squares fit: rows that change move
  by rounding-level amounts either way, more toward the exact fit than away from it.
- Existing HAMILTON.FILTER suites (statsmodels references, the largest-number cases) unchanged.
