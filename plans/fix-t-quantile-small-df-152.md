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
- `student-quantile-polish-math.ts`: one Newton step from the search's root on measure(t) = target, with the residual
  taken from the pair and the rate t·f(t) taken through ln(t²/ν), because t² overflows long before t·f(t) underflows.
  The step is taken only below ν = 1, only for a step under 2⁻³⁰ of t (a longer one means the search stopped at its
  cap on purpose), and only where the pair's error bound over the rate is under half a unit of t. At a tiny ν the
  rate is about as small as ν, and the step would move the search's answer off rather than onto the root.
- `distribution-math.ts`: `studentUpperQuantileHalf` polishes an unscaled search's root, bounded by its rule's cap
  (`BracketRule.cap`), not by the bracket: the rounded tail can stop the doubling a few units short of the root.
  Whether a root is past the largest double is read from the pair residual there where it is trusted, before the
  central mass's own test and the rounded measure.
  `isCappedStudentCriticalPastCap` reads the side of the cap from the same pair residual where it is trusted, so
  `BAYES.NORMAL`'s choice between the search and the log route agrees with the polished root. The rounded tail at
  the cap can be off by more than the root's distance from it.
- `student-cdf-pair-math.ts`: `studentUpperTailPair` gives P(T > t) from the tail's own series as a pair, to the
  tail's relative digits, where that series is the one summed. A tail target's residual is read from it, with an error
  bound relative to the tail (2⁻⁸⁶, over a measured worst near 2⁻⁸⁹ against 300-bit mpmath), instead of from
  1 − P(T ≤ t), whose error is relative to 1. That removed a trust cutoff inside the far tail at which adjacent q gave
  a rising quantile (ν = 0.265 at q ≈ 8.58e-13).
- At the largest double and at the cap, the pair decides the side only where the excess is past its error bound;
  closer than that, the central mass's own test or the rounded measure decides, as before.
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
- Scope of the one-unit claim: only where the residual is trusted. Below a ν of about 2e-10 (and nearer the centre,
  where 1 − P(T ≤ t) is read, at a somewhat larger ν) the search's root stays, off in its last digits as before.
- Mutation checks: undo the pair sum, the z = 40 start, the trust bound or the pair-read cap side, and a suite fails.
