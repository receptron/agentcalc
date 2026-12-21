# feat: INTEG.TEXT integrates by substitution over a polynomial inner function (#128)

#128 asks for INTEG.TEXT rules beyond the core table. The families merged so far take a linear argument u = a·x + b
everywhere (#190, #197, #198, #207, #209, #211, #217). The issue's substitution item, f(g(x))·g′(x) with examples such as
`x*EXP(x^2)`, was still `#N/A`. This family takes it for a polynomial g. The issue stays open for the rest.

## Contract

For a polynomial g of degree 2 or more read with exact coefficients, and a polynomial r = k·g′ for an exact constant k:

| Body            | Text                                      |
| --------------- | ----------------------------------------- |
| `r*f(g)`        | k·F(g), F′ = f, written over the body's g |
| `r/SQRT(g)`     | 2k·`SQRT(g)`, the body's divisor          |
| `r/g^e`         | k·(g/g^e)/(1 − e), g^e as the body has it |
| `r/g`, `r*g^-1` | k·`LN(ABS(g))`                            |

f is one of:

- `EXP`, `SIN`, `COS`, `SINH`, `COSH`: F from the core table's cycling antiderivatives;
- `TAN`, `COT`, `SEC`, `CSC`, `TANH`: F as the fifth family writes it (`symbolic-integral-tangent.ts`);
- `SQRT`: F(t) = (2/3)·t^(3/2), as the core table writes ∫SQRT(u);
- a constant power t^e, e exact and not a whole number from 0: the core table's power rule over t, t·t^e/(e + 1) with
  e as written, t^(e + 1) for a whole e + 1, LN(ABS(t)) for e = −1;
- c^t for a constant base c: c^t/LN(c), with the core table's test of c.

k, and k divided by e + 1 or 1 − e, are written exactly and are `#N/A` past 10^15. For a call, and for c^g, a minus
sign of k or of F is written once, in front. A whole 1 − e is written as the power g^(1 − e).

- **Method.** d/dx F(g(x)) = f(g(x))·g′(x), so ∫k·g′·f(g) dx = k·F(g). r = k·g′ is checked exactly
  (`substitution-math.ts`, pure).
- **Where the text has a value.** g, the call, and any power or SQRT the body divides by are the body's own nodes, so
  F(g) is evaluated over the same doubles as the body. SQRT(g) and g^(3/2) both need g ≥ 0; g·g^e and g/g^e have a
  value wherever g^e does; LN(ABS(g)) wherever g ≠ 0, as 1/g needs. The SEC and CSC gaps of the fifth family carry over.
- **Order.** The rule is tried after the earlier product rules, and after partial fractions for a ratio, so every
  body those rules took keeps its text. A g of degree 1 is left to them.
- **What is `#N/A`.**
  - r that is not a constant times g′ (`x^2*EXP(x^2)`), and a zero r.
  - Two factors that are functions of x besides r (`x*EXP(x^2)*EXP(x)`), and a power of f(g) (`x*SIN(x^2)^2`).
  - An inner function that is no polynomial (`COS(x)*EXP(SIN(x))`, `LN(x)/x`). That needs symbolic matching of g′
    against an arbitrary factor and stays for a later family.
  - LN and the inverse functions of g, and a divisor that is a call other than SQRT (`x/EXP(x^2)`).
  - A g read inexactly, through a parameter, a step or rounding, as in every family.
- **Precision.** The text is exact mathematics evaluated in floating point, as in the core table.

## Ground truth

sympy 1.14.0 `integrate`, each value checked against scipy 1.18.1 `quad` by the generator.

## Implementation

- `src/engine/functions/substitution-math.ts` (pure): `substitutionScale(r, g)` gives k with r = k·g′, else null.
- `src/engine/functions/symbolic-integral-substitution.ts`: reads a factor or a divisor as f(g) and writes k·F(g).
- `src/engine/functions/symbolic-integral-table.ts`: the pieces both rule files share, moved out of
  `symbolic-integral.ts` unchanged (exact coefficients, the cycling table, the power rule over a written base).
- `src/engine/functions/symbolic-integral.ts`: tries the rule in `varyingProduct` and for a quotient with x on both sides.

## Tests

- Unit: `substitutionScale` over seeded g and k, after a term is added (judged by cross products), and the edges.
- sympy 1.14.0 cases in `tests/tools/generate_symbolic_integral_reference.py`, regenerated with `uv run`.
- Engine: texts, `#N/A` bodies, a value wherever the body has one as g crosses 0, and generated bodies checked by
  F′ = f and F(b) − F(a) = INTEGRATE.
- A differential run over seeded generated bodies against `origin/main`: every changed answer was `#N/A` on main.
