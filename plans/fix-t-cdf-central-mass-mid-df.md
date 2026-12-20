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

- `square-ratio-log-math.ts` (new, pure): ln(t²/ν) as a double-double pair, each number taken from its binade (ln 2
  times the exponent as a pair, plus the mantissa's log).
- `ratio-share-math.ts`: `logsOfRatioShare` also returns what ln(1 − x) left out, from an optional low part of ln r and
  the rounding of its own sum. `logX` and `logComplement` are formed exactly as before.
- `special-functions.ts`: `regularizedBetaFromLogs` takes that low part (default 0) and hands it to the small-shape
  route only.
- `small-shape-past-turn-math.ts`: M as a pair (ln y and ln(top + b) summed exactly, the parts of a few units in the
  low half), b·M as a pair by TwoProduct, and e^(hi + lo) − 1 as expm1(hi) + e^hi·lo. Every caller of that route gets
  the more exact arithmetic.
- `student-central-mass-math.ts`: the mass reads ln(t²/ν) as a pair and passes the low part on.
- `student-lower-tail-route-math.ts`: the bound moves up to where the mass, measured against mpmath, stays within
  half a unit of ½ + mass for every t.

## Scope

- Changed: the CDF for x > 0 (and SF for x < 0, KS.1SAMP, one-sample KS.TEST) for ν below the new bound; the t
  quantile, through the shared mass; every incomplete-beta caller on the small-shape past-turn route.
- Left open (#351 stays open): ν from the new bound up to `LARGE_DF`. There the mass's incomplete beta near t ≈ √ν,
  and from ν near ½ the shared incomplete beta at ordinary shapes, are the limit.

## Verification

- Old tree (main) beside the new over generated inputs, changed answers scored against mpmath: the CDF (t, ν, scale),
  the t quantile (q, ν), and the incomplete beta on the small-shape route (a, b, y). No answer may get worse by more
  than a unit; any that gets worse by one is named in the PR.
- `logsOfRatioShare`: old and new `logX` / `logComplement` identical over generated ln r.

## Tests

- `tests/tools/generate_student_lower_tail_reference.py`: ν drawn up to the new bound, plus the example #347 could not
  take (a two-unit mass at a large x) and the issue's examples.
- `tests/engine/test_studentLowerTail.ts`: the bound in both directions, generated x > 0 within a unit up to the bound,
  the caller taking each form on either side, no step down at the tested neighbouring pairs.
- `logSquareRatio` and the low part of `logsOfRatioShare` against exact values; the small-shape route's existing
  reference suite unchanged.
