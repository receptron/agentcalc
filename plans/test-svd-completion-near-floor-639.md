# test: the SVD completion check names a resolved direction within its rounding (#639)

## Finding

`SVD_COMPLETION_SEED=834041`'s case 26 is a 3 × 3 matrix whose third column is three times its first. σ₂ sits just
below σmax·ε and is a real direction: the sweeps resolve it, and the engine keeps U's second column as w₂/σ₂, which
agrees with the exact direction worked by hand from the matrix's power-of-two entries. The test decides which columns
are completions by recomputing A·v₂/σ₂ and comparing within an absolute CLOSE. That product's terms are
large and cancel to a σ₂ many orders smaller, so the rounding already in the stored v₂, and the sum's own, are
magnified past CLOSE: the test took the engine's resolved column for a completion and then failed it for not being a
coordinate's residual. The engine is right.

## Fix (test only)

`isComputed` compares each entry of A·vⱼ/σⱼ within PRODUCT_ROUNDINGS · n · ε · Σ|aᵢₖvₖ| / σⱼ beside CLOSE: the
cancellation's magnification of the rounding, an allowance that covers the measured cases rather than a proven bound.
Two guards keep a completion from passing as computed (Codex round 1, with a matrix whose completed U₂ lies within
that allowance of A·v₂/σ₂):

- where the allowance passes √ε, A·vⱼ/σⱼ names a direction to fewer than half the digits, and the column is judged as
  a completion, as before;
- a column is taken as computed only if it is orthonormal in U to CLOSE, so a column moved within the allowance is
  still judged as a completion.

## Tests

- Case 26 pinned: exactly one completion, the largest residual; its kept column moved within the allowance is
  rejected (red without the orthonormality guard). Red with the old absolute comparison.
- Codex's matrix (columns x, y, 3x): two completions, both the largest residual; its completed U₂ moved within the
  allowance is rejected (red with the cut at a looser level that lets U₂ pass as computed).
- A local differential sweep of the generated check over thousands of seeds, old and new `isComputed` side by side
  (not committed), found failures under the old comparison and none under the new one, with nearly every completion
  still judged as one.
