# feat: INTEG.TEXT integrates a polynomial times EXP·SIN, EXP·COS or a SIN/COS product (#128, fourth family)

#128 asks for INTEG.TEXT rules beyond the core table. The second family (`plans/feat-128-exp-trig.md`) integrates
EXP(u)·SIN(v) and EXP(u)·COS(v). The third (`plans/feat-128-trig-products.md`) integrates whole powers and products of
SIN and COS. Both left a polynomial factor `#N/A`. This family takes it. The issue stays open for the rest.

## Contract

p is a polynomial with exact coefficients, nonzero, of degree at most `MAX_PARTS_DEGREE` (the core parts rule's cap).
It is the product of every factor in x that is not one of the factors below, so it may be split across the body, as in
`x*EXP(x)*(x + 1)*SIN(x)`.

**p·EXP(u)·SIN(v) and p·EXP(u)·COS(v)**, for linear u = a·x + b and v = c·x + d, a ≠ 0 and c ≠ 0, one EXP and one SIN
or COS (no power), in any order:

- The text is `EXP(u)*(S(x)*SIN(v) + C(x)*COS(v))`, with S and C exact polynomials. A part whose polynomial is 0 is left
  out. For p = 1 this is the second family's text, unchanged.
- **Method.** With k = a + ic, e^u·(cos v + i·sin v) = e^(b+id)·e^(kx), and repeated integration by parts gives
  ∫p·e^(kx) = e^(kx)·Σⱼ (−1)ʲ·p⁽ʲ⁾·wʲ⁺¹ for w = 1/k = (a − ic)/(a² + c²). Write R + iI for that sum. Then
  ∫p·e^u·cos v = e^u·(R·cos v − I·sin v) and ∫p·e^u·sin v = e^u·(R·sin v + I·cos v). All of it is exact rational
  arithmetic on the real and imaginary parts.
- The calls EXP(u), SIN(v) and COS(v) are the body's own arguments, so the text has a value wherever the body does.

**p·Π SIN/COS powers**, each factor SIN(uᵢ) or COS(uᵢ) of a linear uᵢ to a whole power from 1, the powers summing to
at least 2 and at most `MAX_TRIG_DEGREE`:

- The product is expanded into Σ cₖ·trig(αₖx + βₖ) exactly as in the third family, and each term is integrated with p:
  - αₖ ≠ 0: ∫cₖ·p·trig(αₖx + βₖ) by the core table's parts rule, so its text has the core table's shape;
  - αₖ = 0: a constant trig(βₖ) times ∫cₖ·p, written `COS(β)*(…)` or `SIN(β)*(…)`, or just ∫cₖ·p for COS(0).
- The terms are summed in halves, as in the third family, to keep the depth budget.
- A polynomial times a single SIN or COS (total power 1) is left to the core parts rule, whose text it keeps.

**Argument limit.** As in the third family: a constant angle βₖ at or past `CIRCULAR_ARGUMENT_LIMIT` makes the answer
`#N/A`, since the text would be `#NUM!` at every x (`x*COS(x - 70000000)*COS(x + 70000000)`). A written varying angle
can reach the limit where none of the body's angles does; the text is then `#NUM!` where the body has a value.

**Exact coefficients.** Every coefficient written, and a² + c², must keep its numerator and denominator below 10^15,
or the answer is `#N/A`, as in the core table.

**What is `#N/A`.**

- p = 0 after exact reading (`(x - x)*SIN(x)^2`), or p past the degree cap (`x^51*SIN(x)^2`).
- Two exponentials, or EXP beside a product of trig factors (`x*EXP(x)*SIN(x)*COS(x)`).
- Another function as the rest (`LN(x)*SIN(x)^2`); TAN, SEC, SINH and the like beside SIN or COS.
- Everything the second and third families already decline.

**Precision.** The text is exact mathematics evaluated in floating point. The expanded polynomials S, C and the parts
terms can cancel far from 0, as the core table's expanded polynomials do.

**Size.** Many expanded terms times a polynomial of high degree can pass the answer's node or character budget, which
is `#NUM!` as for any rule.

**Factors free of x.** They are pulled in front by the core table's `productRule`, unchanged here (see #205).

## Sources

- Integration by parts repeated, ∫p·e^(kx) dx = e^(kx)·Σⱼ (−1)ʲ p⁽ʲ⁾/kʲ⁺¹, the same formula the core table uses for a
  real k; here k is complex and the real and imaginary parts give the SIN and COS factors.
- The product-to-sum formulas, Abramowitz & Stegun 4.3.31–4.3.33, as in the third family.

## Implementation

- `src/engine/functions/exp-trig-integral-math.ts` (pure): `expTrigPolynomials(p, a, c, trig)` gives S, C and a² + c²,
  or null for a = c = 0. It replaces the second family's constant-only `expTrigCoefficients`.
- `src/engine/functions/symbolic-integral.ts`: `polynomialRest` reads the remaining factors as p; `expTrigProduct` and
  `trigProduct` take it.

## Tests

- Unit: S and C differentiate back exactly, (e^u·(S·sin v + C·cos v))′ = e^u·p·trig v, over seeded p, a, c; the edges
  a = c = 0, p = 0 and p = 1.
- sympy 1.14.0 cases in `tests/tools/generate_symbolic_integral_reference.py`, regenerated with `uv run`.
- Text shapes and the `#N/A` bodies above; generated shapes checked by DERIV.TEXT and INTEGRATE.
