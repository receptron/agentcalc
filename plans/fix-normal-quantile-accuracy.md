# Fix: normalQuantile lands several to a dozen-odd units off at ordinary probabilities (#311)

## Problem

`normalQuantile(p)` for ACKLAM_LOW ≤ p < ¼ (and its mirror) starts from Acklam's rational approximation and takes
three Halley steps on `normalCdf(z) − p`. The steps converge, so the answer is the root of the engine's Φ, not of Φ:
`normalCdf` (½·Q(½, z²/2) through the incomplete gamma) is off by tens of units in the last place for z in that band,
and its error carries over to z. More steps and a better start do not change the answer; refining against a more
accurate Φ does. Measured against mpmath (`sqrt(2)*erfinv(2p − 1)`, 50 digits) over a generated grid.

The central band, √2·erfinv(2p − 1), and the tail below ACKLAM_LOW, where `normalCdf` is accurate, are within a few
units already; the central band still misses the nearest double now and then.

## Change

- `src/engine/functions/normal-cdf-excess-math.ts`: `normalCdfExcess(z, p)`, Φ(z) − p for |z| up to the band's edge,
  from Φ's Maclaurin series ½ + z/√(2π)·Σ (−z²/2)ⁿ/(n!(2n + 1)) summed in double-double, so the difference keeps its
  digits where Φ(z) and p agree to the last place of a double.
- `normalQuantile`: for ACKLAM_LOW ≤ p ≤ ½, one Halley step on `normalCdfExcess` from the existing start
  (√2·erfinv(2p − 1) in the central band, Acklam's elsewhere). The tail below ACKLAM_LOW, the subnormal branch, the
  mirror for p > ½ and the answers at 0, 1 and NaN are unchanged; the Halley step is shared by both loops.

## Scope

- Every caller of `normalQuantile` changes by the units it gains in that band. `normalCdf` itself, wrong by the same
  units in the same band, is left as it is: it is a separate function with its own callers (`NORM.S.DIST`, …).
- The tail below ACKLAM_LOW keeps Acklam's start and Halley steps on `normalCdf`, which is accurate there.

## Tests

- `tests/engine/test_normalCdfExcess.ts`: the residual against mpmath values of Φ(z) − p in double-double, and its
  sign and zero at the median.
- `tests/engine/test_normalQuantile*`: every p of a generated grid in the band lands on the nearest double, from
  `tests/tools/generate_normal_quantile_reference.py`.
- Pins derived from `normalQuantile` that move are updated only against mpmath.
