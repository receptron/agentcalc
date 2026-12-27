# fix: a Gaussian log or inverse GLM's scores from the exact products of their factors (#630)

## Problem

A Gaussian log or inverse fit whose group's signed outcomes nearly cancel answered or refused depending on the units
of x, and where it answered, its mean was only within the cancellation share ε·Σ|y|/|Σy| (#630). Each row's score
term w·g′⁻¹·y and w·g′⁻¹·μ was a rounded product before the exact sum saw it, so the product errors could outweigh the
whole cancelling score, and they differ with the units.

## Fix

Following Codex's design consult on #630 (Gaussian-only exact-product score path):

- `src/engine/functions/glm-exact-score-math.ts`, pure: `exactProductScores` forms each row's x·w·(dμ/dη)·(y − μ)
  as the exact product of its factors (y − μ itself exact), sums each column exactly (BigInt dyadics) and rounds once,
  as a mantissa brought near 1 with its own power of two, the IRLS weights' common power taken off.
- `glm-model.ts` gives the Gaussian log and inverse models their dμ/dη as factors: μ, and −μ·μ.
- `glm-math.ts` takes those scores in IRLS and moves by `movesOf`, as a count fit does. Covariance, damping,
  settling and identification are unchanged. Where `movesOf`'s first sum passes the doubles, `exactShrunkMoves`
  (same pure file) sums each move Σ covariance·score exactly and rounds it once, all divided by the one power of two
  that brings the largest within range, so no move is lost to another's size or to an overflowing product (count
  fits share this retry; their first pass is unchanged).
- `dyadic-sum-math.ts`: `dyadicScaled`, the rounding `dyadicScaledSum` already did, exported for an exact total.

## Verification

- `tests/engine/test_glmRows.ts`: the nearly cancelling triple (shares 2^−50 and 2^−30) and both five-row tails now
  answer under log and inverse at every unit of x tried, at the outcomes' exact mean to 1e−12 (far inside the
  cancellation share); a no-constant log fit of tiny outcomes whose covariance is near the top of the doubles answers in every unit;
  the exact-zero refusals, positive fits and signed-pair cases are unchanged.
- The whole GLM suite and the statsmodels fixtures pass.
