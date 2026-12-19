# feat: INTEG.TEXT integrates a linear polynomial times SEC², CSC², SEC·TAN or CSC·COT, and TANH² (#128, seventh family)

#128 asks for INTEG.TEXT rules beyond the core table. The sixth family (`plans/feat-128-tangent-squares.md`) took the
squares of TAN, SEC, CSC and COT and left a polynomial factor and `TANH(x)^2` `#N/A`. This family takes a polynomial of
degree 0 or 1 times SEC², CSC², SEC·TAN or CSC·COT by parts, and TANH². The issue stays open for the rest.

## Contract

For one linear u = a·x + b with an exact nonzero slope a, and p = c₁x + c₀ with exact coefficients (c₁ may be 0):

| Body              | ∫g du = s·F(u) | Text                           |
| ----------------- | -------------- | ------------------------------ |
| `p*SEC(u)^2`      | `TAN(u)`       | `p/a*TAN(u) - c₁/a²·H_TAN(u)`  |
| `p*CSC(u)^2`      | `-COT(u)`      | `-p/a*COT(u) + c₁/a²·H_COT(u)` |
| `p*SEC(u)*TAN(u)` | `SEC(u)`       | `p/a*SEC(u) - c₁/a²·H_SEC(u)`  |
| `p*CSC(u)*COT(u)` | `-CSC(u)`      | `-p/a*CSC(u) + c₁/a²·H_CSC(u)` |
| `TANH(u)^2`       |                | `x - TANH(u)/a`                |

H_F is the fifth family's antiderivative of F: `-LN(ABS(COS(u)))`, `LN(ABS(SIN(u)))`, the half-angle
`LN(ABS(TAN(u/2 + PI()/4)))` and `LN(ABS(TAN(u/2)))`. When c₁ is 0 the logarithm is left out. The sign of −LN and of
the coefficient are folded into one `+` or `-`. Every coefficient is exact and `#N/A` past 10^15.

- **Method.** By parts once: ∫p·g(u) dx = W·F(u) − ∫W′·F(u) dx, with W = s·p/a and W′ = s·c₁/a, a constant, so the
  rest is s·c₁/a² times ∫F du. TANH² is 1 − sech², and (tanh u)′ = sech² u.
- **Degree.** p is at most degree 1. For degree 2 or more, W′ is not constant and the rest is ∫p′·F(u) dx, which is not
  elementary: for example, x²·sec² x leaves a multiple of ∫x·tan x dx. So `x^2*SEC(x)^2` stays `#N/A`.
- **Factors.** The product is read from the factors in any order: a square as one power node or as the call twice
  (`SEC(x)*SEC(x)`). Every call must have one linear u written alike; `SEC(x)*TAN(2*x)` is `#N/A`, and so is
  `SEC(x/10)*TAN(0.1*x)`, whose arguments are equal exactly but can round to opposite sides of a pole.
- **Where the text has a value.** W·F(u) has a value wherever the body does. The logarithm inherits the fifth family's
  documented gaps for SEC and CSC (`#NUM!` at the double nearest a pole, and where u/2 flushes to 0).
- **What is `#N/A`.** A polynomial of degree 2 or more; two different arguments; another power (`x*SEC(x)^3`); any other
  pair (`SEC(x)*COT(x)`); a polynomial times `TAN(x)^2`, `COT(x)^2` or `TANH(x)^2`, which are outside the products
  asked for here.

## Sources

Integration by parts, and the derivatives of tan, cot, sec, csc and tanh (Abramowitz & Stegun §4.3, §4.5).

## Ground truth

sympy 1.14.0 integrates each case. It leaves some `sec(…)**2` forms unintegrated, as in the sixth family; those
cases are given as the same function over `cos(…)**2`. The generator's quad check verifies every value.

## Implementation

- `src/engine/functions/symbolic-integral-tangent.ts` (pure): `secantProduct(names)` gives F and s for a product,
  null for any other; `linearSecantParts(p, a, s)` gives W and the logarithm's coefficient, null past degree 1 or for
  a zero slope; `squareAntiderivative` gains TANH, with a u coefficient in place of the earlier flag.
- `src/engine/functions/symbolic-integral.ts`: `secantPartsRule` reads the factors and the polynomial rest; it is
  tried in `varyingProduct` after the EXP·trig and SIN/COS product rules.

## Tests

- Unit: products taken and refused, frozen entries, s·F′(u) = g(u), and the parts identity W′ + c·a = 0, W·a = s·p.
- sympy 1.14.0 cases in `tests/tools/generate_symbolic_integral_reference.py`, regenerated with `uv run`.
- Engine: texts, `#N/A` bodies, and generated bodies checked by F′ = f and by INTEGRATE on a branch.
