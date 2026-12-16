# fix #187: the power-series route near x = 1 below the turning point

## Problem

`regularizedBetaFromLogs` answers a small 1 − x with a shape past `SERIES_SHAPE` as 1 − (a power series for the other
side), while (a + b)(1 − x) stays within `SERIES_REACH`. Below the turning point the answer is small, so the
subtraction cancels. The route was added when the continued fraction itself lost digits near 1; since #179 the
fraction is taken from 1 − x there and keeps them.

## Approach

- The routing rule moves to `src/engine/functions/beta-series-route-math.ts` as `takesPowerSeries(complement, a, b, belowTurn)`:
  the series is taken only past the turning point, where it serves the upper side with nothing to cancel. Below it the
  continued fraction answers.
- The tiny-shape tail's wide reach was granted for the series route or past the turn; with the series only past the
  turn it is granted past the turn alone. Below the turn the narrow reach is more accurate for a tiny second shape,
  where the wide one's own truncation shows.
- Above the turning point the series and the fraction were measured against mpmath and agree to within the same
  error, so the series stays there.

## Verification

- `tests/engine/test_betaSeriesRoute.ts`: the rule in both directions, its boundaries, the issue's example, and a seeded
  closed-form property (`BETA_SERIES_SEED`) between the turning point and the reach.
- `tests/tools/generate_beta_near_one_reference.py`: spans within the series' reach are added below the turning point,
  with their mirrored cases; the regenerated fixture only adds cases.
- A differential against main over generated inputs: every changed answer is below the turning point inside the old
  series region, none leaves [0, 1], none loses a finite answer.
- Mutants of the rule (side ignored, side reversed, the tail flag as before, each bound made strict) are each caught.

## Scope

- Above the turning point the series is kept; it was not worse there.
- Answers where 1 − x nears an ulp of 1 carry x's own rounding on any route (#193, #200).
