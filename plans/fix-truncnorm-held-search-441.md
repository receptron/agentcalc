# fix: DIST.FIT truncnorm with a far held loc (#441)

## Problem

With loc held far from the data, `DIST.FIT(data, "truncnorm", loc)` climbed from the data's scale and stopped far below
the peak, which lies at a scale of the order of the loc's distance. #431 then refused any held loc more than a million
data ranges away, measured from the farther end, so a held loc just past the near end's reach lost a true peak.

## Change

- `src/engine/functions/truncnorm-held-fit-math.ts` (new, pure): with loc held at or past an end (mirrored so it lies
  past the largest value M), the density on [m, M] is e^(−κ·q), q = d(d + 2g), d = M − x, g = loc − M, κ = 1/(2·scale²).
  q is the square about loc less its least value, so no term cancels however far loc lies. The loglik is concave in κ;
  its slope is q's mean under the density less its sample mean, which falls as κ grows, and the peak is that slope's
  root, bracketed and bisected in log κ.
  - At κ = 0 the slope is the uniform's, a difference of terms far larger than itself near the uniform limit, so it is
    summed exactly over its representable terms (a product far below the rest may round), from distances each exact as a pair, in running sums whose storage stays bounded however long the
    sample. Its sign decides whether a peak exists; it is exactly 0 where the mean square is the uniform's.
  - The units are the width's binary exponent, so data a power of two apart are the same doubles to the solver,
    wherever scaling to them is exact.
  - Permitted forms, everything else `#NUM!`: data and loc that scale to those units exactly, and a slope at κ = 0 of
    at least 2^-960 there, and a positive slope at κ = 2^-960 there (so the root lies above it), so that κ and the slope keep their digits; a far smaller product such as a tiny d² may still round, harmlessly. Data whose variance rounds to zero are refused before the solve, by the standardising path. This is conservative: some refused
    samples have a peak a finer arithmetic would find. It replaced case-by-case guards for tiny gaps and lossy
    scaling after three review rounds each found one more case.
  - At a gentle tilt the slope is that plus its change, ∫(q − q̄₀)·t / ∫(1 + t) with t = expm1(−κ·q).
  - At a steep tilt, E[d²] and E[d] over panels of one unit of κ·q each, d's mean taken directly.
  - Extremes are taken by reduction, so a long sample is not spread into a call.
- `shaped-fits.ts`: a held loc at or past an end takes this solve; `HELD_REACH` is gone. Data whose spread overflows
  are no fit, as the standardising path refuses them. The fit answers only where the cut formed in doubles keeps the peak's loglik to
  `HELD_LOGLIK_SHARE` per value. A loc inside the data keeps the climb.

## Decision

The issue left open the answer where the peak's gain over the uniform limit is below a double's resolution. The solve
finds the scale there too, but at a far loc a and b lie so close that the cut's loglik carries an error larger than the
gain, and above or below the uniform limit by chance. So the cut must keep the peak's loglik within a billionth per
value, compared in the solver's power-of-two units so that the user's units cannot change the decision; it is then
within that of the uniform limit at worst. Where the cut fails it the fit is `#NUM!`. This is a pointwise accuracy
contract, not a reach: near its edge the cut's rounding, and so the answer, varies from loc to loc.

## Tests

- `tests/tools/generate_truncnorm_held_reference.py` writes `tests/engine/fixtures/truncnorm-held-reference.json`:
  mpmath's peak at 600 bits by golden section in log scale, for #441's and #485's samples, samples near the uniform
  limit, crowded samples given as runs, and seeded random ones; samples with no peak are recorded as such.
- `tests/engine/test_truncnormHeldFit.ts`: scale and loglik against the reference, mirror symmetry, abnormal inputs,
  DIST.FIT's answers at both ends (−0 kept), and its refusals: a cut that loses the peak, spread overflow, a long sample.
- `tests/engine/test_truncnormFitCut.ts`: the old reach test becomes the doubled-units check of answers and refusals.
