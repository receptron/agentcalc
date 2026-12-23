# fix: Student's t quantile at a fractional ν (#152)

## Problem

Below ν = 1 the t quantile's search reads a rounded tail or mass. Its relative error, multiplied by measure/(t·f(t))
as ν shrinks, left the root many units from mpmath's at #152's examples.

## Approach

- `student-cdf-pair-math.ts`: `studentCdfAboveMedianPair` returns P(T ≤ t) as a double-double pair, and
  `studentCdfAboveMedian` rounds it once, as before. `halfRiseLogGamma`, the ln Γ(a + ½) − ln Γ(a) that ln B(ν/2, ½)
  comes from, sums the k ≥ 2 terms of its asymptotic series as pairs, with pair coefficients, and starts the series
  from z = 40. Before, those terms were summed in doubles and started from z = 20, where the first term left out is
  past a pair's last digit. Neither change moved a rounded CDF in the sampled differential under Tests (a sample, not a proof): only the pair's low part changes, and the
  differential under Tests shows it.
- `student-cdf-pair-math.ts`: `measureRatioExcess` gives measure/target − 1 for the tail (falling) or the mass, from
  the beta series summed at t. Where it is the measure's own series, the ratio is formed through the series' log front
  less ln(2·target), taken from target's binade, so nothing underflows and the error is relative to the measure; else
  the measure is ½ less the other series. Measured against 300-bit mpmath over 7,000 generated (t, ν), tails up to
  1.8e308 and masses at t down to 1e-290, the worst error is near 2⁻⁹⁵; the bound used is 2⁻⁸⁶.
- `student-quantile-polish-math.ts`: one Newton step from the search's root, share = ±excess · target/(t·f(t)), the
  rate taken through ln(t²/ν), because t² overflows long before t·f(t) underflows. The step is taken for
  2⁻²⁶ ≤ ν < 1 and a step under 2⁻³⁰ of t (a longer one means the search stopped at its cap on purpose). The ν floor
  makes the decision independent of q: the step's error, 2⁻⁸⁶ · measure/(t·f(t)), stays under half a unit of t where
  ν·measure/(t·f(t)) is at most about 1.5 (measured over 20,000 roots), which holds from about 3.4e-10 up. Earlier
  rounds gated the step per point on the residual's error, and adjacent q or levels on either side of that gate came
  out in the wrong order.
- `distribution-math.ts`: `studentUpperQuantileHalf` polishes an unscaled search's root, bounded by its rule's cap
  (`BracketRule.cap`), not by the bracket: the rounded tail can stop the doubling a few units short of the root.
  Whether a root is past the largest double, and `isCappedStudentCriticalPastCap`'s side of the cap, are read from the
  residual where its sign is past the error bound; closer, the central mass's own test or the rounded measure decides,
  as before.
- Out of scope: a scaled (subnormal) tail target keeps the search's root, and nothing changes from ν = 1 up.

## Tests

- `tests/tools/generate_student_quantile_small_df_reference.py` (mpmath, bisection in ln t): #152's examples and
  generated ν in [1e-5, 1) with q over the tail's range. `test_studentQuantileSmallDf.ts` checks the answer is within
  a unit of mpmath's root, checks every bound of the step in both directions, and checks the cap side at a
  `BAYES.NORMAL` case whose root mpmath puts just below the cap.
- `tests/tools/generate_student_cdf_pair_reference.py`: `halfRise` rows at tiny shapes and on both sides of z = 40.
  `test_studentCdfPair.ts` tightens the allowed gap to pair precision.
- The generator's `boundaries` group: roots a few units past a doubling, and roots on either side of the largest double.
- Old-versus-new differential of the rounded CDF over generated t and ν (ν from 1e-20 up): bit-identical on the sample.
- Scope of the one-unit claim: 2⁻²⁶ ≤ ν < 1. Below it the search's root stays as before; an adjacent-level reversal
  found at ν = 1.4e-8 is the search's own and is the same on main.
- Adjacent q and levels: the generator's `boundaries` and `criticals` rows, and a sweep over 15 ν with 600 adjacent
  doubles each, found no reversal from 2⁻²⁶ up.
- Mutation checks: undo the pair sum, the z = 40 start, the ν floor, the binade log of the target or the certain-sign cap side, and a suite fails.
