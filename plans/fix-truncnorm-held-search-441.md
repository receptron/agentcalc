# fix: DIST.FIT truncnorm with a far held loc (#441)

## Problem

With loc held far from the data, `DIST.FIT(data, "truncnorm", loc)` climbed from the data's scale and stopped far below
the peak, which lies at a scale of the order of the loc's distance. #431 then refused any held loc more than a million
data ranges away, measured from the farther end, so a held loc just past the near end's reach lost a true peak.

## Change

- `src/engine/functions/truncnorm-held-fit-math.ts` (new, pure): with loc held at or past an end (mirrored so it lies
  past the largest value M), the density on [m, M] is e^(−κ·q), q = d(d + 2g), d = M − x, g = loc − M, κ = 1/(2·scale²).
  q is the square about loc less its least value, so no term cancels however far loc lies. The loglik is concave in κ
  and its slope is q's sample mean less its mean under the density, which falls as κ grows: the peak is that equation's
  root, bracketed and bisected in log κ. The mean is taken in two parts, d² and d's offset from the middle, the offset
  over Gauss–Legendre nodes paired about the middle with expm1 so a slight tilt keeps its digits; where the density
  falls steeply it is integrated over panels of one unit of κ·q each. The peak's loglik comes from the same terms.
- `shaped-fits.ts`: a held loc at or past an end takes this solve; `HELD_REACH` is gone. The fit answers only where the
  cut formed in doubles keeps the peak's loglik within `TRUNCNORM_LOGLIK_SHARE` per value, the rule a free loc's restore
  keeps. A loc inside the data keeps the climb.

## Decision

The issue left open the answer where the peak's gain over the uniform limit is below a double's resolution. The scale
is solved through the score, which resolves it there too, but at such a loc a and b lie so close that the cut formed in
doubles no longer holds the peak; that answers `#NUM!` by the existing free-loc rule rather than by a fixed reach.

## Tests

- `tests/tools/generate_truncnorm_held_reference.py` writes `tests/engine/fixtures/truncnorm-held-reference.json`:
  mpmath's peak at 600 bits by golden section in log scale, for #441's and #485's samples, steep samples, and seeded
  random ones; samples with no peak are recorded as such.
- `tests/engine/test_truncnormHeldFit.ts`: scale and loglik against the reference, existence against
  `hasFiniteTruncnormPeak`, mirror symmetry, abnormal inputs, and DIST.FIT's answers and refusals.
- `tests/engine/test_truncnormFitCut.ts`: the old reach test becomes the doubled-units check of answers and refusals.
