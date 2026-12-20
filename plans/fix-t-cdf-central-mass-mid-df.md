# Fix: Student's t CDF for x > 0 from ν = 1e-4 up still rounds through 1 − upper tail (#351)

## Problem

#347 answers P(T ≤ x), x > 0, as ½ + P(0 < T < x) only for ν below `CENTRAL_MASS_DF_BELOW`. Above it the CDF is
still `1 − P(T > x)`, off by up to tens of units against mpmath. The bound stayed low because the mass itself, at a
large x, could be about a unit off, and ½ + mass then lands two units away where `1 − tail` happened to be on it.

## Cause, by ν

- Small ν, large x: the mass takes `smallShapePastTurn`, −expm1(b·M), b = ν/2, with M ≈ ln(1 − x) = −ln(1 + x²/ν),
  which runs to hundreds. Three roundings at that size are multiplied by b and land in the answer: ln(x²/ν) formed from
  `Math.log(x)` and `Math.log(ν)`, the sum M, and the product b·M.
- Small ν, x near √ν: the mass's incomplete beta is good while ν is small and loses digits as ν grows.
- ν from about ½ up: the mass and the tail go through the same incomplete beta at ordinary shapes and are off by the
  same amount; no choice of form helps there.

## Change

- `square-ratio-log-math.ts` (new, pure): ln(t²/ν) as the plain double 2·ln t − ln ν, which every route reads as
  before, and what that double left out, from each number's binade (ln 2 times the exponent as a pair, the mantissa's log as a double, or as a pair in
  `preciseLogSquareRatio`, which costs a few times more and only the root decision below reads).
- `ratio-share-math.ts`: `logsOfRatioShare` is unchanged; a new `logsOfRatioSharePair` also returns what ln(1 − x) left out: the low part of ln r times its slope,
  and the rounding of its own sum. `logX` and `logComplement` are formed exactly as before.
- `special-functions.ts`: `regularizedBetaFromLogs` takes that low part, optional, and hands it to the small-shape route
  only.
- `small-shape-past-turn-math.ts`: M's double is the same plain sum; a caller that passes a low part gets M with each
  step's rounding and that low part beside it, b·M by TwoProduct (its own rounding kept where Veltkamp's split
  overflows, for an M near the largest double), and e^(b·M) − 1 as expm1(hi) + e^hi·lo. `farHalfShapePair` gives
  I_x(½, b) for a tiny y as a pair to a pair's digits (M as ln y plus the far-tail shape series, e^(b·M) − 1 as a pair),
  for the root decision only, so the mass's every evaluation does not pay for it. A caller that passes none takes the old arithmetic: where ln y is not large, M's own parts
  are rounded about as much as their sum, and the pairs would move answers either way by that rounding.
- `student-central-mass-math.ts`: the mass forms and passes the low part only for ν below the CDF's bound, where the
  mass is the CDF's answer; above it ln(t²/ν) is the plain double, as before, with no pair work. Above it b is large enough that M's own parts set its digits, and the pairs only moved the t
  quantile's root, sometimes further from its target.
- `distribution-math.ts` / `student-central-mass-math.ts`: the t quantile's search decides at the largest double
  whether its root is a double at all. A rounded mass equal to ½ − q there does not say which side the exact mass is
  on, and t's spacing there is far wider than the mass's, so the central search compares the mass as a pair with
  ½ − q at that point only; elsewhere, and in the capped search, the rounded mass is compared as before.
- `student-lower-tail-route-math.ts`: the bound moves up to where the mass, measured against mpmath, stays within
  a unit of ½ + mass at the sampled t; above it, near t ≈ √ν, the mass's incomplete beta passes a unit.

## Scope

- Changed: the CDF for x > 0 (and SF for x < 0, KS.1SAMP, one-sample KS.TEST) for ν below the new bound; the t
  quantile there, through the shared mass, including the capped search under the conjugate posteriors (`BAYES.NORMAL`
  with no numeric sample reaches it), whose ends may move by the last digits. Other callers of the incomplete beta and of `logsOfRatioShare` are
  unchanged, bit for bit.
- Left open (#351 stays open): ν from the new bound up to `LARGE_DF`. There the mass's incomplete beta near t ≈ √ν,
  and from ν near ½ the incomplete beta at ordinary shapes the mass and the tail share, are the limit.

## Verification

- Old tree (main) beside the new over generated inputs, changed answers scored against mpmath: the CDF (t, ν, scale)
  by units from the rounded value; the t quantile (q, ν, one and two tails) by how far the exact tail at the answer is
  from its target, in units of the target, since a flat mass gives a run of roots; neighbouring x for steps down.
  No answer may get worse by more than a unit; any that gets worse by one is named in the PR.
- The incomplete beta on the small-shape route, and `logsOfRatioShare`'s `logX` / `logComplement`, identical old and
  new over generated inputs.

## Tests

- `tests/tools/generate_student_lower_tail_reference.py`: ν drawn up to the new bound, plus the example #347 could not
  take (the mass more than a unit away at a large x) and the issue's example; each case also carries ln(x²/ν) and
  ln(1 − x) split into a double and its remainder.
- `tests/engine/test_studentLowerTail.ts`: the bound in both directions, generated x > 0 within a unit up to the bound,
  the caller taking each form on either side, no step down at the tested neighbouring pairs; `logSquareRatio` and the
  low part of `logsOfRatioShare` against the split references.
- `tests/engine/test_betaSmallShapePastTurn.ts`: the paired route against the existing mpmath reference, and the
  answer's slope in the low part.
