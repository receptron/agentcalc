# feat: INTEG.TEXT integrates a polynomial times or over SQRT of a quadratic (#128)

#128 lists `1/SQRT(1-x^2)` among the bodies INTEG.TEXT leaves `#N/A`. The substitution rule
(`plans/feat-integ-text-substitution-128.md`) answers p·f(g) only where p is a multiple of g′, so `x/SQRT(1 - x^2)` is answered and
`SQRT(1 - x^2)`, `1/SQRT(1 - x^2)` and `x^2*SQRT(x^2 + 1)` are not. This family takes them. The issue stays open for its
other families.

## Contract

p·√q or p/√q for an exact polynomial p and a quadratic q = cx² + bx + a with exact coefficients, √q written `SQRT(q)`,
`q^(1/2)`, `POWER(q, 0.5)` or, for the quotient, `q^(-1/2)`; the exponent must read as ±1/2 exactly and as the engine
evaluates it. It is tried after the substitution rule, so every body that rule answered keeps its text.

**Method.** ∫p/√q = R·√q + λ·J with J = ∫dx/√q, deg R = deg p − 1: differentiating, p = R′·q + R·q′/2 + λ, and matching
the coefficient of xᵏ gives c·k·rₖ₋₁ + b·(k + ½)·rₖ + a·(k + 1)·rₖ₊₁ = pₖ, solved from the top power down, λ from k = 0
(`quadratic-root-math.ts`, exact fractions). ∫p·√q is ∫(p·q)/√q. J is written over v = (2cx + b)/√|D|, D = b² − 4ac:

- c > 0, D < 0: ASINH(v)/√c;
- c > 0, D > 0: SIGN(v)·LN(|v| + √(4c/D)·√q)/√c, which is sign(v)·acosh|v|/√c with √(v² − 1) written as √(4c/D)·√q over
  the body's own q, so the text needs no square root that rounding could leave negative where the body's is not;
- c < 0, D > 0: ASIN(−v)/√(−c).

**What is `#N/A`.** D = 0 where λ ≠ 0 (J would be a logarithm of |x − r| over the body's √q, left for a later family),
c < 0 with D < 0 where λ ≠ 0 (√q is nowhere real), a second root or another function of x in the product, a power of √q
other than ±1, p·q past degree `MAX_ROOT_DEGREE`, and a coefficient past 10^15. Where λ = 0 the text is R·√q alone, which
holds for any q: `(x^2)^0.5` is `1/2*x*SQRT(x^2)`.

**Precision.** R·√q and λ·J can cancel near the vertex of q, as the core table's expanded terms do.

## Files

- `src/engine/functions/quadratic-root-math.ts` (new, pure): `rootReduction`.
- `src/engine/functions/symbolic-integral-quadratic-root.ts` (new): reading √q, writing R·√q + λ·J.
- `src/engine/functions/symbolic-integral-substitution.ts`: falls back to the quadratic-root rule where its own declines;
  `SubstitutionTools` extends the quadratic-root tools.
- `src/engine/functions/symbolic-integral.ts`: the tools gain `polynomial` and `valueOf`; a lone `SQRT(q)` or `q^(1/2)`
  reaches the substitution pass.

## Tests

- `tests/engine/test_quadraticRootMath.ts`: generated p and q, p = R′·q + R·q′/2 + λ exactly.
- sympy cases in `tests/tools/generate_symbolic_integral_reference.py` for each sign of c and D, products and quotients.
- `tests/engine/test_symbolicIntegralQuadraticRoot.ts`: texts, `#N/A` bodies, the degree cap, generated bodies where
  q > 0 (F′ = f and INTEGRATE) and for any q with real roots (the text has a value where the body does, F′ = f).
- Behaviour kept: the branch and its base run side by side over generated bodies around SQRT, powers and functions of
  polynomials; every body the base answered keeps its text, and every newly answered body passes F′ = f and the
  defined-where-the-body-is check at points across both signs of x.
