# test: the SVD completion check reads which columns the engine completed (#639)

## Finding

`SVD_COMPLETION_SEED=834041`'s case 26 is a 3 × 3 matrix whose third column is three times its first. σ₂ sits just
below σmax·ε and is a real direction: the sweeps resolve it, and the engine keeps U's second column as w₂/σ₂, which
agrees with the exact direction worked by hand from the matrix's power-of-two entries. The test decided which columns
were completions by recomputing A·v₂/σ₂ within an absolute CLOSE. That product's terms are large and cancel to a σ₂
many orders smaller, so the rounding already in the stored v₂, and the sum's own, are magnified past CLOSE: the test
took the engine's resolved column for a completion and then failed it for not being a coordinate's residual. The
engine is right.

## Why the test cannot decide it from outside

Rounds 1 and 2 of the Codex review allowed for that rounding, then guarded the allowance, and each version still
misjudged some generated matrix: a completion passing as computed, a resolved column failed by the guard, and a
resolved column whose error sits in v beyond any product estimate. Below σmax·ε, A·v/σ can magnify rounding in v past any fixed tolerance,
and orthonormality cannot tell how a vector was produced.

## Fix

The engine reports what it decided: `Svd.completed`, per column of U, true where the column was completed rather than
computed as A·vⱼ/σⱼ (all false for a wide matrix, whose completions are in V, and for `tallKeptSvd`, which completes
nothing). The test checks the rule against that decision:

- no column whose σ is above σmax·ε is completed;
- every column not completed is unit and orthogonal to the rest of U, to CLOSE;
- every completed column is the normalised residual of a coordinate with the largest residual off the columns not
  completed and the completions before it.

Which columns are kept is pinned by named matrices instead: the existing fixtures, the tables with a repeated or
scaled column (every σ below σmax·ε completed), case 26 (one completion), Codex's matrix with columns x, y, 3x (two),
and `[[1, 0], [0, ε/2], [0, 0]]`, whose second direction is exactly e₂ and must be kept (Codex's addition: a
wrong-but-orthonormal kept direction would otherwise pass).

## Verification

- The suite passes at the seeds that failed under each earlier form, and over a local sweep of further seeds.
- Mutations: never keeping a direction below σmax·ε turns the pinned keep tests red; reporting nothing as completed
  turns the completion tests red. Dropping the engine's orthogonality check is caught by `test_svdSmallDirections.ts`.
