# feat: WHITTAKER (#402, second bullet)

## Goal

Whittaker-Henderson smoothing (the Hodrick-Prescott filter at order 2), as scipy 1.18's `signal.whittaker_henderson` with a given λ.

## Design

- `whittaker-math.ts`: the band of I + λDᵀD built from the signed binomial difference weights, an LDLᵀ factorisation of the symmetric band, forward and back substitution.
- `whittaker.ts`: wrapper; values through `seriesArg`, λ ≥ 0, order a whole number ≥ 1 below the count, else `#NUM!`; spills along the series.
- Not offered: scipy's REML choice of λ and case weights. Both can follow if asked.

## Verification

- `tests/tools/generate_whittaker_reference.py`: scipy 1.18.1 over seeded series, orders 1-4, λ from 0 to 1e5 → `test_whittakerReference.ts`.
- `test_whittaker.ts`: λ 0 identity, the large-λ polynomial limit, a line kept at order 2, refusals.

This PR covers only the WHITTAKER bullet of #402.
