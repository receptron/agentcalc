# test: the SVD completion check names a resolved direction within its rounding (#639)

## Finding

`SVD_COMPLETION_SEED=834041`'s case 26 is a 3 × 3 matrix whose third column is three times its first. σ₂ sits just
below σmax·ε and is a real direction: the sweeps resolve it, and the engine keeps U's second column as w₂/σ₂, which
agrees with the exact direction worked by hand from the matrix's power-of-two entries. The test decides which columns
are completions by recomputing A·v₂/σ₂ and comparing within an absolute CLOSE. That product sums large terms
that cancel to a σ₂ many orders smaller, so its rounding moves the first entry well past CLOSE: the test took the engine's resolved
column for a completion and then failed it for not being a coordinate's residual. The engine is right.

## Fix (test only)

`isComputed` compares each entry of A·vⱼ/σⱼ within the rounding of its row's product,
PRODUCT_ROUNDINGS · n · ε · Σ|aᵢₖvₖ| / σⱼ, beside CLOSE. Where that rounding passes NAMED_DIRECTION the product no
longer names a direction (a σ that is rounding itself), and the column is judged as a completion, as before.

## Tests

- Case 26 pinned: exactly one completion, the largest residual. Red with the old absolute comparison
  (PRODUCT_ROUNDINGS 0), and red without the NAMED_DIRECTION cut, which would let the true completion pass as computed.
- A local sweep of the generated check over many seeds (not committed) found failures under the old comparison and
  none under the new one, with nearly every completion still judged as one.
