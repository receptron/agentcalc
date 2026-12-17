# feat: INTEG.TEXT for logarithms and inverse functions (part of #128)

#128 lists seven families of rules beyond INTEG.TEXT's core table, and is sized L with "can be split by family". This PR takes the first family: logarithms and inverse functions, alone and times a polynomial. The other families stay open on #128:

- EXP times SIN/COS, and powers and products of trigonometric functions;
- TAN, COT, SEC, CSC and TANH;
- substitution;
- quadratics under SQRT;
- irreducible denominators of degree 3 or more;
- by-parts coefficients past 2^53.

## Contract

For u = a·x + b, with a and b read exactly (the existing ratio reader, every number below 10^15), and p a polynomial with exact coefficients of degree up to 50 (p = 1 for the function alone), INTEG.TEXT writes ∫p·f(u) dx by parts. The integral is ∫p·f(u) = P·f(u) − ∫P·a·f′(u), with P = ∫p.

| f                                                          | f′(u)        | written                                                                       |
| ---------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------- |
| LN(u); LOG(u, c), c free of x; LOG(u) and LOG10(u), c = 10 | 1/(u·LN c)   | P̃·f(u) − (∫P̃/(x − r))/LN(c), P̃ = P − P(r), r = −b/a (no division for LN)      |
| ATAN(u), ATANH(u)                                          | 1/(1 ± u²)   | (P − β)·f(u) − D̃(u) − α/(±2)·LN(1 ± u²), from Q = D·(1 ± t²) + αt + β, D̃ = ∫D |
| ASIN(u), ACOS(u)                                           | ±1/√(1 − u²) | (P − λ)·f(u) ∓ S(u)·SQRT(1 − u²)                                              |
| ASINH(u)                                                   | 1/√(u² + 1)  | (P − λ)·ASINH(u) − S(u)·SQRT(u² + 1)                                          |

Q(t) = P((t − b)/a) throughout. For ATAN and ATANH, dividing Q by w gives ∫Q/w dt = ∫D + α/(2ε)·LN(w) + β·f(t). For the roots, S and λ solve ∫Q(t)/√w(t) dt = S(t)·√w(t) + λ·g(t), with w = εt² + δ and g′ = 1/√w. Differentiating gives the identity S′·w + ε·t·S + λ = Q, solved exactly from the top coefficient down. The same form works for ACOS, whose f = −g + π/2, because the constant is dropped.

- **Where the text has a value.** The call, and u inside `LN(1 ± u^2)` and `SQRT(…)`, are written as the body writes them (`LN(2*x + 1)`, `SQRT(1 - (0.1*x - 0.6)^2)`), never expanded into a polynomial in x. So wherever the body has a value, the text has one. LN and LOG need u > 0. ASIN and ACOS need |u| ≤ 1, and as the engine evaluates them, |u| ≤ 1 gives 1 − u² ≥ 0. ATANH needs |u| < 1, which gives 1 − u² > 0. This holds even where the body rounds u (u = 0.1·16 − 0.6 evaluates to exactly 1). The converse is not claimed: a constant factor 0 folds to 0, as `0*SQRT(x)` does in the core table. A polynomial factor that is the zero polynomial (`(x - x)*LN(x)`) is declined (`#N/A`), as it was for SQRT.
- **Exact coefficients.** Every coefficient is an exact fraction. The polynomials the rule names must keep every numerator and denominator below 10^15, or the answer is `#N/A`, as in the core table. Those are x = (t − b)/a, P, Q, the quotients and remainders of each division, S, λ, and every polynomial written. So `x*ASIN(x/50000000)` is `#N/A`: its Q is 1250000000000000·t². The bound is not applied inside one step, such as Horner's running sum while composing, a division's running remainder or the recurrence's products. That work is BigInt arithmetic, exact at any size, as APART's own work is in the core table. The bound exists because a number past 10^15 would be rounded when written and read back, and a value inside one exact step is never written. No polynomial in x is built from u² (the remainder is worked in t = u), so a large slope such as `ATANH(100000000*x)` is written without passing 10^15.
- **Precision.** The text is exact mathematics evaluated in floating point, as in the core table. Expanded polynomials far from 0 (`(x-1)^50*LN(x-1)`; the core table already does the same for `(x-1)^50*x`) and tiny slopes (`ATAN(x/100000000000000)`, where 1 + u² rounds to 1 and the LN term vanishes) cancel and lose digits the body keeps. This is documented in docs/functions.md rather than worked around. A remedy (keeping the shifted power whole, or a LN1P the engine does not have) would be its own change across the core table.
- **What is `#N/A`.** A slope that is not exact (`LN(y*x)`, `ASIN(0.1*x + 0.2*x - 0.3*x)`), a step inside u (`LN(x + SIGN(x))`), a LOG base in x (`LOG(x, x)`), two transcendental factors (`EXP(x)*LN(x)`, `LN(x)*ATAN(x)`), and a u that is not linear (`LN(x^2)`). A negated factor (`x*(-LN(x))`) is `#N/A` as `x*(-EXP(x))` is in the core table; `(-x)*LN(x)` and `-(x*LN(x))` integrate.
- **Left out: ACOSH.** sympy 1.14.0 leaves `acosh(x + 2)` and `x*acosh(2*x)` unintegrated, even rewritten as logarithms or with `manual=True`. There is no ground truth to hold the rule to, so ACOSH stays `#N/A`.
- **Left out: ACOT and ACOTH.** DERIV.TEXT's parser does not read them, so the body is `#VALUE!` before any rule runs.

## Sources

The by-parts identity, the antiderivative of a polynomial over a linear factor, and the derivatives of the inverse functions are the textbook ones (Abramowitz & Stegun 4.4 and 4.6 for the derivatives). The S, λ recurrence is derived above by differentiating, not transcribed.

## Implementation

- `src/engine/functions/inverse-integral-math.ts` holds the pure exact-polynomial steps: `integratedPolynomial` (moved here from symbolic-integral.ts), `polynomialAt`, `composedWithLinear`, `logParts`, `quadraticParts` and `rootParts`.
- `src/engine/functions/symbolic-integral-inverse.ts` holds the rule over expressions. The writer, the linear reader and the polynomial writer are injected.
- In `symbolic-integral.ts`, `partsRuleOf` gives a by-parts rule for a factor g(u): the cycling functions as before, then the inverse ones. `callRule` and `varyingProduct` use it in place of `linearCall`. A differential run gave identical text for every body: old and new code over seeded generated bodies without the new functions.

## Tests

- `tests/tools/generate_symbolic_integral_reference.py` adds sympy 1.14.0 cases for each new function, alone and times polynomials, each checked against scipy's quad. Every existing value is unchanged.
- In `tests/engine/test_symbolicIntegral.ts`:
  - text-shape cases;
  - a seeded generated test of logarithms and inverse functions times polynomials (F′ = f by DERIV.TEXT, and F(b) − F(a) = INTEGRATE);
  - the new functions added to the random-tree test;
  - `#N/A` cases for the bodies listed above.
- `tests/engine/test_inverseIntegralMath.ts` checks each pure step by the identity that defines it, over generated exact polynomials, plus the edge inputs (the zero polynomial and constants).
