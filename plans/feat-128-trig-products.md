# feat: INTEG.TEXT integrates powers and products of SIN and COS (#128, third family)

#128 asks for INTEG.TEXT rules beyond the core table. Its earlier families are logarithms and inverse functions
(`plans/feat-128-inverse-functions.md`) and EXP times SIN or COS (`plans/feat-128-exp-trig.md`). This plan is the third
family: powers and products of sines and cosines. The issue stays open for the rest.

## Contract

The rule takes a product of factors, each SIN(uᵢ) or COS(uᵢ) of a linear uᵢ = aᵢ·x + bᵢ.

- Each slope aᵢ is nonzero and every coefficient is exact.
- A factor may be raised to a whole power n ≥ 1, written `^n` or `POWER(…, n)`.
- The powers sum to at most `MAX_TRIG_DEGREE`, counting factors without a power as 1.
- Factors free of x may stand beside them, as in the core table.
- Examples: `SIN(x)^2`, `COS(2*x + 1)^3`, `SIN(x)*COS(x)`, `SIN(2*x)*SIN(3*x)`, `SIN(x)^2*COS(x)^3`, `COS(x)*COS(x + 1)`.

**Method.** The product-to-sum identities turn the product into an exact sum Σ cₖ·SIN(αₖx + βₖ) + Σ dₖ·COS(αₖx + βₖ):

- sin A·sin B = ½(cos(A − B) − cos(A + B))
- cos A·cos B = ½(cos(A − B) + cos(A + B))
- sin A·cos B = ½(sin(A + B) + sin(A − B))

Each angle is normalized: α > 0, or α = 0 and β ≥ 0, using sin(−θ) = −sin θ and cos(−θ) = cos θ. Equal terms are then merged.

**Integration, term by term.**

- c·SIN(αx + β) becomes −c/α·COS(αx + β), and d·COS(αx + β) becomes d/α·SIN(αx + β).
- A term with α = 0 is a constant times x. For example, the ½ in sin²x = ½ − ½·cos 2x gives ½·x.

**The text.** The angles are written as exact polynomials, `2*x + 2` for 2·(x + 1). So the text does not keep the body's call arguments as written.

- **Argument limit.** The engine's SIN and COS answer `#NUM!` from 2^27 on (`CIRCULAR_ARGUMENT_LIMIT`).
  - A written angle is a sum of the body's angles, so it can reach that limit where none of the body's angles does. Then the text is `#NUM!` where the body has a value, as with the core table's floating-point steps.
  - A constant angle at or past the limit would make the text `#NUM!` at every x, so that answer is `#N/A` (`COS(x - 70000000)*COS(x + 70000000)`).
- **Depth.** The terms are summed in halves, so a sum of many terms stays within the depth budget.

**Exact coefficients.** Every coefficient, slope and intercept that is written must keep its numerator and denominator below 10^15, or the answer is `#N/A`, as in the core table. Work inside one step is exact BigInt arithmetic.

**What is `#N/A`.**

- A polynomial times a trig product (`x*SIN(x)^2`). That is a later family.
- TAN, SEC and the other trigonometric functions, and SINH and COSH in a product with SIN or COS.
- A negative, fractional or non-constant power (`SIN(x)^-1`, `SIN(x)^0.5`, `SIN(x)^x`).
- A total power past `MAX_TRIG_DEGREE`.
- A zero or inexact slope, as in the core table.

A single SIN(u) or COS(u) and a polynomial times one of them keep the core table's text. EXP times SIN or COS keeps the second family's text.

**Precision.** The text is exact mathematics evaluated in floating point. Terms can cancel where the body is small, as a sum of high-frequency terms does near a zero of the body. That is the same documented cancellation as the core table's expanded polynomials.

**Factors free of x.** They are pulled in front by the core table's `productRule`, unchanged here, which flattens the product. So `SIN(x)*(y*(y*(1/y))*(1/y))*SIN(x)` is written `y*y*(1/y)*(1/y)*(…)`, and `y*y` can underflow to 0 or overflow where the body does not. Main does the same for `x*(y*(y*(1/y))*(1/y))*EXP(x)`. That pre-existing defect is #205, not part of this family.

## Sources

The product-to-sum formulas are Abramowitz & Stegun 4.3.31–4.3.33.

## Implementation

- `src/engine/functions/trig-product-math.ts` (pure):
  - `linearizedTrigProduct(factors)` gives the merged, normalized terms, or null past the degree cap;
  - `integratedTrigTerms(terms)` gives the integrated trig terms and the terms that multiply x.
- `src/engine/functions/symbolic-integral.ts` reads the factors and writes the terms. It is used for a lone power of SIN or COS and, in `varyingProduct`, when every factor in x is such a factor.

## Tests

- sympy 1.14.0 cases in `tests/tools/generate_symbolic_integral_reference.py`, regenerated with `uv run`.
- Text shapes and the `#N/A` bodies above.
- Generated products: the derivative at random points (by DERIV.TEXT) and INTEGRATE's value on an interval.
- Unit tests for the pure functions: the linearized sum equals the product at seeded points, and the integrated terms differentiate back to the terms. Also the degree cap, single factors and angles that cancel to 0.
