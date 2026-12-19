# Fix: normalQuantile lands several to a dozen-odd units off at ordinary probabilities (#311)

## Problem

`normalQuantile(p)` below ¼ (and its mirror) starts from Acklam's rational approximation and takes
three Halley steps on `normalCdf(z) − p`. The steps converge, so the answer is the root of the engine's Φ, not of Φ:
`normalCdf` (½·Q(½, z²/2) through the incomplete gamma) is off by up to tens of units in the last place for z
between the central band and a few units into the tail, and its error carries over to z. More steps and a better start do not change the answer; refining against a more
accurate Φ does. Measured against mpmath (`sqrt(2)*erfinv(2p − 1)`, 50 digits) over a generated grid.

The central band, √2·erfinv(2p − 1), and the far tail, where `normalCdf` is accurate, are within a few units already;
the central band still misses the nearest double now and then.

## Change

- `src/engine/functions/normal-cdf-excess-math.ts`: `normalCdfExcess(z, p)`, Φ(z) − p for |z| ≤ 4.5,
  from Φ's Maclaurin series ½ + z/√(2π)·Σ (−z²/2)ⁿ/(n!(2n + 1)) summed in double-double, so the difference keeps its
  digits where Φ(z) and p agree to the last place of a double.
- `normalQuantile`: for SERIES_FROM (1e-5) ≤ p ≤ ½, one Halley step on `normalCdfExcess` from the existing start
  (√2·erfinv(2p − 1) in the central band, Acklam's elsewhere). Below SERIES_FROM the steps on `normalCdf`, the subnormal
  branch, the mirror for p > ½ and the answers at 0, 1 and NaN are unchanged.
- Near halfway: where the step's rounded sum lies within HALFWAY_SCREEN of a unit of halfway (far wider than the step's
  own error), the residual is taken again at the rounded z and the nearer of z and its neighbour is kept. The residual's
  error sets how close to halfway that decides correctly, an observed scale rather than a proven bound; it is largest at
  the band's low edge. Closer than that, either neighbour may be answered. The decision itself, `nearerDouble`, is its
  own pure function, tested from both doubles beside halfway.

## Scope

- Every caller of `normalQuantile` receives the improved z in that band; a caller's own output can move by much more
  than z's units where it cancels or exponentiates (`=LOGNORM.INV(0.05,1.64485362695147E15,1E15)`), so the old
  outputs are not a tolerance to restore. `normalCdf` itself, wrong by the same
  units in the same band, is left as it is: it is a separate function with its own callers (`NORM.S.DIST`, …).
- Below SERIES_FROM the quantile keeps Acklam's start and Halley steps on `normalCdf`; the resulting quantile was measured within a unit in z there (the CDF itself is not that accurate), and the subnormal branch keeps its own log route;
  the series loses too many digits to cancellation further out.

## Tests

- `tests/engine/test_normalQuantileNearest.ts`: every p of a generated grid in [1e-5, 1 − 1e-5], and of a hunt for p
  whose quantile is near halfway, lands on the nearest double; engine snapshots of main's answers just outside the
  band must not move; from `tests/tools/generate_normal_quantile_nearest_reference.py`, which also writes the residual's references.
- Pins derived from `normalQuantile` that move are updated only against mpmath.
