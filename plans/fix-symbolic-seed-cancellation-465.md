# fix: DERIV.TEXT against TAYLOR property at a large scale (#465)

## Problem

`test_symbolicCalculus.ts`'s generated check compares DERIV.TEXT's k-th derivative, evaluated at x0, with TAYLOR's
k!·c_k, within 1e-8 relative to the expected value (or 1). For `EXP(LN(3 + x^2))*EXP(5^2)`, f''' is exactly 0 while the
derivative text's terms are of the size of e^25; the text evaluates to rounding left over from that cancellation.

## Finding

Neither side is wrong: TAYLOR answers 0, and the text's residue is a few ulps of its terms. The tolerance measured
the error against the result instead of against the terms that cancelled to it.

## Fix (test only)

Scale the tolerance by the largest of |f|, |f'|, …, |f⁽ᵏ⁾| at x0 (from TAYLOR's own coefficients), the size of the
terms the k-th derivative's text cancels. A wrong derivative is off by the size of those terms, so it still fails.

## Verified

The failing seed passes; a sweep over many seeds passes; a derivative text deliberately perturbed fails.
