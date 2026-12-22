# feat: WHITTAKER (#402, second bullet)

## Goal

Whittaker-Henderson smoothing (the Hodrick-Prescott filter at order 2), as scipy 1.18's `signal.whittaker_henderson` with a given λ.

## Design

- `whittaker-math.ts`: the solver follows the normal equations' condition 1 + λ·4ᵖ. For λ·4ᵖ ≤ 1, LDLᵀ of the band of I + λDᵀD, as scipy, which keeps a tail far below the largest value. Beyond that, [I; √λ·D]x ≈ [y; 0] by Givens rotations into a banded R, whose condition is the square root; each row travels at most about p + 1 rows. Past λ·ε > 8 (scipy's cut) or λ·4ᵖ > 2^64 (this engine's bound; scipy usually but not always falls back there), the least-squares polynomial of degree p − 1, as the projection onto an Arnoldi basis on [−1, 1], so a high order keeps the exact limit where numpy drops rank. `solverFor` compares λ with the powers of two directly. Tiny values are shifted up by a power of two; overflowed cells only are solved again shifted down by 1, 2, 4, … 64 bits in turn until a solve is finite before scaling back, then, with cells within 2^−20 of the largest number, about the values' midpoint (order 1) or least-squares polynomial of degree p − 1 (order 2 up); a cell within 2^−46 past the largest number is the largest; order 1's limit is the mean and order 2's the line, from exact sums rounded before division; higher orders' coefficients are exact dots with a rounded basis; order 1 is kept within the values' range. Accuracy is relative to the largest value, as scipy's, not to each cell's size; a cell within the rotations' error of the largest number may be classified either way (documented range limit). Frames keep the centre in units of the largest value, so neither it nor the difference overflows. λ = 0 and a constant series return the values. The work limit is 4,000,000 on values × (order + 1)².
- `whittaker.ts`: wrapper; values through `seriesArg`, λ ≥ 0, order a whole number ≥ 1 below the count, the work limit for λ > 0, else `#NUM!`; spills along the series. A huge blank reference answers `#ERROR!` through the shared `seriesArg` (#444).
- Not offered: scipy's REML choice of λ and case weights. Both can follow if asked.

## Verification

- `tests/tools/generate_whittaker_reference.py`: scipy 1.18.1 over seeded series, orders 1-4, λ from 0 to 1e5. Fixed ill-conditioned series use an 80-digit solve where the engine solves, since scipy itself is off there. Where the engine answers the polynomial limit they use scipy's limit, after checking scipy's answer against numpy's polynomial fit for each fixed series; two impulses at λ·4ᵖ = 1 cover LDLᵀ → `test_whittakerReference.ts`.
- `test_whittaker.ts`: λ 0 identity at any order, a quadratic kept at order 3 at small and huge λ, a line at a large λ, both ends of the number range (exact subnormal answers, values near the largest number, a tiny λ's tail in both directions), lines at orders where the limit answers, a long order-1 series, the work limit, the argument order, refusals.

This PR covers only the WHITTAKER bullet of #402.
