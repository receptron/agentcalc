# feat: INTEG.TEXT integrates ACOSH of a linear u, alone or times a polynomial (#128)

#128 lists "LN, LOG, ATAN, ASIN, ACOS, ATANH and the other inverse functions". The inverse-function family
(`plans/feat-128-inverse-functions.md`) shipped LN, LOG, LOG10, ATAN, ATANH, ASIN, ACOS and ASINH; ACOSH is the one the
engine's DERIV.TEXT reads that was left out (ACOT, ACOTH and the like are not read at all, so their bodies stay
`#VALUE!`). The issue stays open for its other families.

## Contract

p·ACOSH(u) for a linear u = a·x + b with exact coefficients and an exact polynomial p (1 when alone), as the other
inverse functions take them.

**Method.** By parts as for ASINH: ∫p·f(u) = P·f(u) − ∫P·a·f′(u), f′(u) = 1/√(u² − 1), and in t = u the remaining
∫Q(t)/√(t² − 1) dt = S(t)·√(t² − 1) + λ·ACOSH(t) (`rootParts` with ε = 1, δ = −1), so the text is
(P − λ)·ACOSH(u) − S(u)·√(u² − 1), u written as the body has it. `=INTEG.TEXT(LAMBDA(x, ACOSH(x)))` is
`"x*ACOSH(x) - SQRT(x^2 - 1)"`.

**Domain.** ACOSH(u) has a value only where u ≥ 1, and there u² − 1 rounds to no less than 0, so the added square root
imposes no further restriction, within the double-range limits docs/functions.md states (a polynomial times the call
can overflow first). ∫dt/√(t² − 1) is ACOSH(t) for t > 1, extended continuously to 1, which is all the body allows.

## Files

- `src/engine/functions/symbolic-integral-inverse.ts`: `ACOSH` in `ROOT_SHAPES`.
- Headers and the registry description; docs/functions.md; docs/ChangeLog.md.

## Tests

- `tests/engine/test_symbolicIntegral.ts`: texts for `ACOSH(x)` and `x*ACOSH(x)`, a value at u = 1, `ACOSH(x^2)` still
  `#N/A`, and ACOSH among the generated inverse calls (F′ = f and INTEGRATE, polynomial factors included).
- sympy cases: sympy 1.14.0 integrates neither `acosh` nor the logarithm form of a polynomial times it or of most
  linear arguments, so the reference cases are ACOSH of x, 2x and x/2 alone, given to sympy as ln(u + √(u² − 1)).
- Behaviour kept: base and branch side by side over generated bodies with inverse functions; only bodies with ACOSH
  change.
