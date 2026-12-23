# fix: DERIV.TEXT against TAYLOR property at a large scale (#465)

## Problem

`test_symbolicCalculus.ts`'s generated check compares DERIV.TEXT's k-th derivative, evaluated at x0, with TAYLOR's
k!·c_k, within 1e-8 relative to the expected value (or 1). For `EXP(LN(3 + x^2))*EXP(5^2)`, f''' is exactly 0 while the
derivative text's terms are of the size of e^25; the text evaluates to rounding left over from that cancellation.

## Finding

Neither side is wrong: TAYLOR answers 0, and the text's residue is a few ulps of its terms. The tolerance measured
the error against the result instead of against the terms that cancelled to it.

## Fix (test only)

Keep the relative bound, and allow besides it 64 epsilons of the largest lower derivative of positive order,
|f'|, …, |f⁽ᵏ⁻¹⁾| at x0 (from TAYLOR's own coefficients): a heuristic for the size of the terms the k-th derivative's
text can cancel. f itself is left out, as its constant part (`EXP(5^2) + COS(x)^2`) never reaches the text. Codex
round 1 showed that scaling 1e-8 by |f| let a lost derivative pass beside such a constant.

## Verified

The failing seed passes; a sweep over many seeds passes; deterministic checks accept #465's rounding and reject a
lost third derivative beside a large constant.
