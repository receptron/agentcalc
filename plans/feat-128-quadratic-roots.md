# feat: INTEG.TEXT integrates a polynomial times or over SQRT of a quadratic (#128)

#128 lists `1/SQRT(1-x^2)` among the bodies INTEG.TEXT leaves `#N/A`. The substitution rule
(`plans/feat-integ-text-substitution-128.md`) answers p·f(g) only where p is a multiple of g′, so `x/SQRT(1 - x^2)` is answered and
`SQRT(1 - x^2)`, `1/SQRT(1 - x^2)` and `x^2*SQRT(x^2 + 1)` are not. This family takes them. The issue stays open for its
other families.

## Contract

p·√q or p/√q for an exact polynomial p and a quadratic q = cx² + bx + a with exact coefficients, √q written `SQRT(q)`,
`q^(1/2)`, `POWER(q, 0.5)`, `q^(-1/2)`, or any of them to the power −1; an exponent must read as ±1/2 (−1) exactly
and as the engine evaluates it. It runs on a third pass, after the pass with substitution has failed on the whole body,
so every body that pass answered keeps its text, a retry of a product with its constant factors included.

**Method.** ∫p/√q = R·√q + λ·J with J = ∫dx/√q, deg R = deg p − 1: differentiating, p = R′·q + R·q′/2 + λ, and matching
the coefficient of xᵏ gives c·k·rₖ₋₁ + b·(k + ½)·rₖ + a·(k + 1)·rₖ₊₁ = pₖ, solved from the top power down, λ from k = 0
(`quadratic-root-math.ts`, exact fractions). ∫p·√q is ∫(p·q)/√q. J is written over v = (2cx + b)/√|D|, D = b² − 4ac:

- c > 0, D < 0: ASINH(v)/√c;
- c > 0, D > 0: SIGN(v)·LN(|v| + √(4c/D)·√q)/√c, which is sign(v)·acosh|v|/√c with √(v² − 1) written as √(4c/D)·√q over
  the body's own q, so the text needs no square root that rounding could leave negative where the body's is not;
- c < 0, D > 0: 2·ATAN(w/(1 + k·√q))/√(−c) for w = −v and k = √(−4c/D), the half-angle form of ASIN(w)/√(−c) with
  √(1 − w²) = k·√q, so a w that rounds just past ±1 at a root of q still has a value.

**What is `#N/A`.** D = 0 where λ ≠ 0 (J would be a logarithm of |x − r| over the body's √q, left for a later family),
c < 0 with D < 0 where λ ≠ 0 (√q is nowhere real), a second root or another function of x in the product, a power of √q
other than ±1, p·q past degree `MAX_ROOT_DEGREE`, and a coefficient past 10^15, p·q's included. Where λ = 0 the text is R·√q alone, which
holds for any q: `(x^2)^0.5` is `1/2*x*SQRT(x^2)`.

**Precision.** R·√q and λ·J can cancel near the vertex of q, as the core table's expanded terms do. Where the engine
rounds q to 0 or above though it is negative exactly (the vertex of a q with c > 0 and D > 0 at a large x, v rounding to
0 too), the LN form has no value though the body does.

## Files

- `src/engine/functions/quadratic-root-math.ts` (new, pure): `rootReduction`.
- `src/engine/functions/symbolic-integral-quadratic-root.ts` (new): reading √q, writing R·√q + λ·J.
- `src/engine/functions/symbolic-integral-substitution.ts`: falls back to the quadratic-root rule where its own declines
  and `roots` is on; `SubstitutionTools` extends the quadratic-root tools.
- `src/engine/functions/symbolic-integral.ts`: a third pass (`PASSES`) with `roots` on; the tools gain `polynomial`; a lone
  `SQRT(q)` or `q^(1/2)` reaches the substitution passes.
- `src/engine/functions/inverse-integral-math.ts`: `rootParts` is `rootReduction` for w = εt² + δ (old and new run side
  by side over generated Q, ε and δ agree).

## Tests

- `tests/engine/test_quadraticRootMath.ts`: generated p and q, p = R′·q + R·q′/2 + λ exactly.
- sympy cases in `tests/tools/generate_symbolic_integral_reference.py` for each sign of c and D, products and quotients.
- `tests/engine/test_symbolicIntegralQuadraticRoot.ts`: texts, `#N/A` bodies, the degree cap, generated bodies where
  q > 0 (F′ = f and INTEGRATE) and for any q with real roots (the text has a value where the body does, F′ = f).
- Behaviour kept: the branch and its base run side by side over generated bodies around SQRT, powers and functions of
  polynomials; every body the base answered keeps its text, and every newly answered body passes F′ = f and the
  defined-where-the-body-is check at points across both signs of x.
