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
  the measure is ½ less the other series. It returns an `errorScale` with the excess: 1 for the measure's own series,
  whose error against 300-bit mpmath over generated (t, ν) stays far under the bound used, 2⁻⁸⁶; ½/target where the
  measure is ½ less the other series, whose error is relative to that series (at most ½), not to the measure. A sign
  is taken as certain only past 2⁻⁸⁶ · errorScale. That bound holds near 0, where a sign is decided; a large excess
  also carries its own final rounding, relative to itself. The generator's `complemented` group (Codex's round-4 mass at
  ν = 2⁻²⁶, masses at the capped search's top and the largest double, and drawn masses and tails on that branch) holds
  every row within that bound, and its first row is past the bound relative to the measure alone.
- `student-quantile-polish-math.ts`: one Newton step from the search's root, share = ±excess · target/(t·f(t)), the
  rate taken through ln(t²/ν), because t² overflows long before t·f(t) underflows. The step is taken for
  2⁻²⁶ ≤ ν < 1, a target that is a normal double at scale 1 (`readsPairResidual`: a subnormal tail is worked at a
  scale, and half a two-sided p below the smallest normal, or the one just below twice it whose half rounds up to it, is
  rounded, so neither is the probability itself; `TailTarget.exact` carries that from the caller), and a
  step under 2⁻³⁰ of t (a longer one means the search stopped at its cap on purpose). The ν floor makes the decision
  independent of q on one route. Where the measure is ½ less the other series the step's error is 2⁻⁸⁶ · ½/(t·f(t));
  at such a central root t² ≥ ν and the tail is at least ¼, so t·f(t) ≥ ν/8 and the error is at most 2⁻⁵⁸ from the
  floor up (Codex's round-5 bound). Where it is its own series the step's error, 2⁻⁸⁶ · measure/(t·f(t)), stays under half a unit of t where
  ν·measure/(t·f(t)) is at most about 1.5 (measured over 20,000 roots), which holds from about 3.4e-10 up. Earlier
  rounds gated the step per point on the residual's error, and adjacent q or levels on either side of that gate came
  out in the wrong order.
- `distribution-math.ts`: `studentUpperQuantileHalf` polishes an unscaled search's root, bounded by its rule's cap
  (`BracketRule.cap`), not by the bracket: the rounded tail can stop the doubling a few units short of the root.
  Whether a root is past the largest double, and `isCappedStudentCriticalPastCap`'s side of the cap where the root is
  polished, are one rule (`isBelowRootAtCap`): the residual where its sign is past the error bound; closer, the central
  mass's own test, else the rounded measure. Outside the polished range the cap is read from the rounded measure, as on
  main, so it agrees with the unpolished search's own bisection (`test_normalPosteriorFarReach` holds the two together). A subnormal target's side is read as before; main misreads some of those, which #470 tracks.
- Out of scope: a scaled (subnormal) tail target keeps the search's root, and nothing changes from ν = 1 up.
- Scope decided with Codex after round 4: one-unit accuracy where the root is polished, and order between adjacent
  inputs on one route. Where the route changes between two adjacent inputs (the subnormal scale, the closed-form
  critical value, the step's reach at the capped search's top, either end of the ν range) they can reverse; this is
  documented in docs/functions.md and left to #469.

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
  doubles each, found no reversal from 2⁻²⁶ up on one route; Codex's round 4 found reversals where the route
  changes, which #469 tracks.
- The polishing step's error budget where the measure is ½ less the other series: over generated ν from 2⁻²⁶ and
  roots of every route, 2⁻⁸⁶ · ½/(t·f(t)) stayed well under half a unit of t (a sample, not a proof).
- The generator's `uncertain` rows: masses at ν = 2⁻²⁶ whose rounded target is inside the residual's error, where
  `certainPairRootShare` gives no share while `pairRootShare` does.
- Mutation checks: undo the pair sum, the z = 40 start, the ν floor, the binade log of the target, the certain-sign cap side, the ½/target error scale or the certainty test itself, and a suite fails.
