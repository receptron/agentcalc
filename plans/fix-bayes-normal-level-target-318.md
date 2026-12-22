# fix: BAYES.NORMAL's t critical value from the exact level (#318)

## Problem

Below the cap of its quantile search, `BAYES.NORMAL`'s t critical value solved the mass P(0 < T < t) = ½ − q with
q = (1 − level)/2 rounded. Below a level of ½, 1 − level rounds, in either direction, and the mass target is off by what it lost; at a
tiny ν a small change in the mass is a large relative change in t, so the interval was off well past 1e-12 just below
#317's log route. A level whose 1 − level rounds to 1 gave a target of 0 and a zero-width interval.

## Approach

- `distribution-math.ts`: the quantile equation takes an optional mass target; `cappedStudentCritical(level, ν)` and
  `studentCritical(level, ν)` solve with level/2 (exact, except where halving rounds), and `isCappedStudentCriticalPastCap(level, ν)` asks the same
  equation at the cap. From a level of ½ up, 1 − level is exact and level/2 is the double ½ − q, so those answers keep
  their bits. The tail equation, used where q is below the central range, is unchanged.
- `small-level-critical-math.ts`: where the mass P(0 < T < t) = f(0)·t·(1 − (ν + 1)/(6ν)·t² + …) is linear in t to a
  double's digits, t = level / (2 f(0)) directly. At ν and level ≤ 2⁻⁶⁰ the density is √ν/2·(1 + t²/ν)^(−½) to a double's digits and the mass
  (ν/2)·asinh(t/√ν), so t = √ν·sinh(level/ν), within 1e-12 (inverting adds about level²/(2ν) to ln t; where sinh
  overflows the search answers). Neither form halves the level, so a level where halving rounds keeps
  its digits; together they cover the levels whose (1 − level)/2 rounds to ½ with a root the search could not reach.
  At an infinite ν f(0) is the normal's. Left for #423: a subnormal ν or a subnormal t, which need a scale carried through.
- `conjugate-posterior-math.ts`: `posteriorReach` uses them; the rounded-tail predicate it replaced had no other caller.
- Out of scope: from a level of ½ up at ν near 1e-3, the remaining error is the upper tail's own (a few units of the
  incomplete beta, magnified by 1/ν), #152's subject. The other callers of the capped quantile (POWER.TTEST, the
  integrand quantile) are not BAYES.NORMAL's.

## Tests

- `tests/tools/generate_bayes_level_target_reference.py` (mpmath, bisection on ln t from the exact level): levels a
  fraction of the cap's at tiny ν, and tiny or below-½ levels at ordinary ν.
- `tests/engine/test_bayesLevelTarget.ts`: within 1e-12 of mpmath, directly and through `normalPosterior`; from ½ up
  bit-identical to the rounded-tail search; a positive t where the rounded tail gave 0.
- `test_normalPosteriorFarReach.ts`: the search's expected answer is now the level-based search's, and below a level of
  ½ also mpmath's half-width; a root within its steps of the cap may answer by either route.
