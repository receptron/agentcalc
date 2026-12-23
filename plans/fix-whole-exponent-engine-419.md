# fix: INTEG.TEXT reads an exponent whole only where the engine's is whole too (#419)

## Problem

An exponent that is exactly whole but that the engine evaluates to a non-whole double (`2+0.1+0.2-0.3`) was read as a
whole power. The body has no value for a negative base, but the text had one over the whole interval.

## Rule

`keepsWhole(exact, engineValue)` in `symbolic-float.ts`, pure: an exponent read exactly as a whole number is kept
only where the engine's value is that same number; a non-whole exponent keeps. An exponent whose engine value is
unknown, as where x cancels from it unproven (`2+x-x`), is not trusted; a proven `x-x` leaves a known value, and
`2+0.1+0.2-0.3+(x-x)` is off by a step like the issue's exponent. `keptWhole` passes the exact exponent
through it. In the reader the check runs in the symbolic pass on every whole power, whatever its base reduces to; the
exact pass under a numeric subtree skips it, as that subtree is checked against the engine as a whole, so `x^(1^(2+0.1+0.2-0.3)+1)`, whose exponent the engine has as 2, keeps its
text.

Applied at every place an exponent is read exactly, not only the reader the issue names:

- `powerOf` in `symbolic-rational-reader.ts` (the polynomial reader, `^` and `POWER`);
- `exponentConstant` in `symbolic-integral.ts`, used by the power rule, the tangent-square rule, the secant and trig
  factor readers, and the substitution tools (`exponentOf`, renamed from `constantOf`).

## Decision (Codex consult)

Three pins in `test_symbolicIntegralSubstitution.ts` gave a text for such exponents. Two (`(x + 1)^(-1 + …)` and
`(x - 1)^(50.3 - 0.2 - 0.1)`, both spellings) answered over an interval where the body is `#NUM!`, so they are
repinned to `#N/A`. `x^3/(x^4 + 2)^(1 + …)` has a positive base and lost a correct text; keeping it would need a
sign analysis that exact arithmetic cannot carry to the engine's evaluation, so it is accepted as `#N/A`. An
exponent near −1 that is not whole (`-0.9999`) and engine-whole exponents (`50.5 - 0.5`) keep their texts.

## Tests

`tests/engine/test_symbolicWholeExponent.ts`: `keepsWhole` / `keptWhole` in both directions; the issue's bodies
across many shapes answer `#N/A`; kept exponents still read as whole powers; a generated property that the text has
a value only where the body does.

## Verification

Old and new compared over generated bodies: every change is an exponent near but not equal to a whole number as
the engine computes it, now `#N/A`.
