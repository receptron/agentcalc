# feat: WHITTAKER (#402, second bullet)

## Goal

Whittaker-Henderson smoothing (the Hodrick-Prescott filter at order 2), as scipy 1.18's `signal.whittaker_henderson` with a given λ.

## Design

- `whittaker-math.ts`: the least-squares problem [I; √λ·D]x ≈ [y; 0] reduced by Givens rotations into a banded R (rows added by first column, each travelling at most about p + 1 rows), then back substitution: conditioned as the square root of scipy's normal equations, so no pivot check, drift heuristic or polynomial switch is needed (the solve approaches scipy's polynomial limit past λ·ε > 8). Tiny values shifted up by a power of two, a retry shifted to about 1 when values near the largest number overflow, order-1 answers kept within the values' range; λ = 0 and a constant series return the values; a work limit of 4,000,000 on values × (order + 1)².
- `whittaker.ts`: wrapper; values through `seriesArg`, λ ≥ 0, order a whole number ≥ 1 below the count, the work limit for λ > 0, else `#NUM!`; spills along the series. A huge blank reference answers `#ERROR!` through the shared `seriesArg` (#444).
- Not offered: scipy's REML choice of λ and case weights. Both can follow if asked.

## Verification

- `tests/tools/generate_whittaker_reference.py`: scipy 1.18.1 over seeded series, orders 1-4, λ from 0 to 1e5; fixed ill-conditioned series against an 80-digit solve (scipy itself is off there), and scipy's polynomial limit past the cut-over → `test_whittakerReference.ts`.
- `test_whittaker.ts`: λ 0 identity at any order, a quadratic kept at order 3 at small and huge λ, a line at a large λ, both ends of the number range (exact subnormal answers, values near the largest number), the work limit, the argument order, refusals.

This PR covers only the WHITTAKER bullet of #402.
