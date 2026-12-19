# Fix: Student's t CDF at a tiny ν rounds twice through 1 − upper tail (#165)

## Problem

`studentUpperTail(t, ν)` answers a negative t as `1 − P(T > |t|)`. At a tiny ν the upper tail sits near ½: its
incomplete beta keeps only absolute digits there, and the subtraction rounds a second time. `DIST("t", x, ν, "cdf")`
for x > 0, its SF for x < 0, and KS.1SAMP / one-sample KS.TEST through `testAgainst` all read this route.

## Change

- `src/engine/functions/student-lower-tail-route-math.ts`: `isCentralMassRoute(ν)`, the rule: below
  `CENTRAL_MASS_DF_BELOW` the lower tail is taken as ½ + P(0 < T < |t|). The bound is where the mass, measured
  against mpmath, stays within a unit; there the upper tail at the largest double is still above ¼, so every finite t
  takes the same form and no switch steps the CDF down between
  two neighbouring x, as a switch on the tail's own value (¼, the t quantile's switch) did. Within the form, the mass's
  own last unit can still reverse between neighbours, far less often than 1 − tail did; the mass is left as it is.
- `studentUpperTail`: for a negative t on the incomplete-beta route, asks the rule and answers
  `scale · (½ + studentCentralMass(|t|, ν))` where it says so, `scale − tail` otherwise. The product is exact for the
  power-of-2 scales callers pass; only the quantile searches pass one, and they evaluate t ≥ 0. A positive t, and every ν from
  `LARGE_DF` up, are unchanged.

## Why not the issue's suggested fix

`0.5 + studentCentralMass(-t, df)` for every negative t fixes the example, but the central mass's own incomplete beta
loses digits as ν grows: from ν near 1e-3 up it is sometimes further from the rounded answer than `1 − tail` was, and
between the bound and there, at a large t, it can be two units away though `1 − tail` was the rounded value. The
bound was measured against mpmath on generated (t, ν), weighted to large t: below it every changed answer is within a
unit of the rounded value, nearly all on it; a few that were on it are now a unit away, the cost of rounding once
instead of twice. The ν from the bound up keep `1 − tail`, still off by tens of units; a more accurate mass there is
left out.

## Scope

- Changed: negative t, ν below the bound. Reached by `DIST`'s `"t"` CDF and SF, KS.1SAMP and KS.TEST.
  T.DIST and T.DIST.RT truncate ν to an integer, so they never reach it.
- Left out: ν from `LARGE_DF` up, where `normalUpperTail` forms `1 − tail` the same way (taking `normalCdf` there
  moves most answers to the rounded value but a few one unit away, as the transformed z is itself rounded); a positive t
  at a tiny ν, whose upper tail near ½ is off by tens of units; ν between the bound and `LARGE_DF`. Each is an issue
  draft.
- The quantile searches only evaluate t ≥ 0, so they are unchanged.

## Tests

- `tests/tools/generate_student_lower_tail_reference.py` writes the mpmath CDF on both sides of x = 0 at generated tiny
  ν, and the issue's example.
- `tests/engine/test_studentLowerTail.ts`: DIST's CDF and SF example, KS.1SAMP's statistic, generated x > 0 within a
  unit, generated x < 0 within the tail's existing accuracy, the rule in both directions (boundary, NaN, ∞), the bound's
  defining property, the caller taking each form on either side of the bound, and no step down across the old switch or near the largest double.
