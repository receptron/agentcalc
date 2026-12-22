# feat: WHITTAKER (#402, second bullet)

## Goal

Whittaker-Henderson smoothing (the Hodrick-Prescott filter at order 2), as scipy 1.18's `signal.whittaker_henderson` with a given λ.

## Design

- `whittaker-math.ts`: the band of I + λDᵀD built from the signed binomial difference weights, an LDLᵀ factorisation of the symmetric band, forward and back substitution; values scaled by a power of two near 1 first; λ = 0 returns the values; scipy's polynomial limit (numpy `Polynomial.fit` on [−1, 1]) where λ·ε > 8 or a pivot is not positive and finite; a work limit on values × (order + 1)².
- `whittaker.ts`: wrapper; values through `seriesArg`, λ ≥ 0, order a whole number ≥ 1 below the count, the work limit for λ > 0, else `#NUM!`; spills along the series. A huge blank reference answers `#ERROR!` through the shared `seriesArg` (#444).
- Not offered: scipy's REML choice of λ and case weights. Both can follow if asked.

## Verification

- `tests/tools/generate_whittaker_reference.py`: scipy 1.18.1 over seeded series, orders 1-4, λ from 0 to 1e5, and fixed series for lost pivots, the λ cut-over and a large λ still solved → `test_whittakerReference.ts`.
- `test_whittaker.ts`: λ 0 identity at any order, the polynomial limit, a quadratic kept at order 3, both ends of the number range, the work limit, the argument order, refusals.

This PR covers only the WHITTAKER bullet of #402.
