# feat: INTEG.TEXT integrates by substitution over a polynomial inner function (#128)

#128 asks for INTEG.TEXT rules beyond the core table. The families merged so far take a linear argument u = a·x + b
everywhere (#190, #197, #198, #207, #209, #211, #217). The issue's substitution item, f(g(x))·g′(x) with examples such as
`x*EXP(x^2)`, was still `#N/A`. This family takes it for a polynomial g. The issue stays open for the rest.

## Contract

For a polynomial g of degree 2 or more read with exact coefficients, and a polynomial r = k·g′ for an exact constant k:

| Body            | Text                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------ |
| `r*f(g)`        | k·F(g), F′ = f, written over the body's g                                                        |
| `r/SQRT(g)`     | 2k·`SQRT(g)`, the body's divisor                                                                 |
| `r/g^e`         | k·(g/g^e)/(1 − e), g^e as the body has it; g^(1 − e) for a whole 1 − e; k·`LN(ABS(g))` for e = 1 |
| `r/g`, `r*g^-1` | k·`LN(ABS(g))`                                                                                   |

f is one of:

- `EXP`, `SIN`, `COS`, `SINH`, `COSH`: F from the core table's cycling antiderivatives;
- `TAN`, `COT`, `SEC`, `CSC`, `TANH`: F as the fifth family writes it (`symbolic-integral-tangent.ts`);
- `SQRT`: F(t) = (2/3)·t^(3/2), as the core table writes ∫SQRT(u);
- a constant power t^e, e exact and not a whole number from 0: the core table's power rule over t, t·t^e/(e + 1) with
  e as written, t^(e + 1) for a whole e + 1, LN(ABS(t)) for e = −1;
- c^t for a constant base c: c^t/LN(c), with the core table's test of c.

For `r/g^e` the base is tried as g first, then the whole divisor as g with e = 1 (`x^3*(x^4 + 2)/(x^4 + 2)^2`).

k, and k divided by e + 1 or 1 − e, are written exactly and are `#N/A` past 10^15. For a call, and for c^g, a minus
sign of k or of F is written once, in front. A whole 1 − e is written as the power g^(1 − e).

- **Method.** d/dx F(g(x)) = f(g(x))·g′(x), so ∫k·g′·f(g) dx = k·F(g). r = k·g′ is checked exactly
  (`substitution-math.ts`, pure).
- **The exponent as the engine computes it.** An exponent written from numbers alone is read exactly only where the
  engine agrees up to rounding. The power rule divides by e + 1 (or 1 − e), which magnifies that rounding, and a whole
  e + 1 decides the sign of a negative base's power. So where e + 1 is not 0, it must agree with e + 1 as the engine
  computes it: within `RAISED_AGREEMENT`, relative, and equal wherever the engine's is a whole number. A rejected power
  does not fall through to an expansion: the ratio reader holds a whole exponent to a tighter agreement, so it declines
  every exponent this check does. `(x - 1)^(50.3 - 0.2 - 0.1)` keeps its compact text, as on main.
  `x*(x^2 + 1)^(-1 + 1/2^46 - (0.1 + 0.2 - 0.3)*256)`, whose exponent the engine computes as −1, is `#N/A`. So is a
  whole exponent read one unit off the engine's, such as `100000000000000 + (0.1 + 0.2 - 0.3)*2^30*2^24`. The check
  is in the power rule both this rule and the core table's u^e use, so it covers the core table too.
- **Exempt: e + 1 exactly 0.** The logarithm divides by nothing. Where the engine has e + 1 as a rounding-sized
  number instead, the text's slope differs from the body's by that number times ln g, relatively, which is rounding.
  So `(x + 1)^(-1 + (0.1 + 0.2 - 0.3)*256)` stays `LN(ABS(x + 1))`, as on main, and `x^3/(x^4 + 2)^(1 + …)` gives
  `1/4*LN(ABS(x^4 + 2))`.
- **Reading r.** r is read with the ratio reader's own bounds; the by-parts degree cap does not apply.
- **Cancellation the engine does not do** (#344): the shared reader checks a part against the engine only where it is
  written from numbers alone. So a part with x that reads as a constant, and terms in x whose coefficients cancel
  exactly but not as the engine computes them (`C*x - 99999999999999*x` for a C read as 10^14 that the engine has one
  unit higher), are read as written, for this rule as for every rule. They are fixed there, by #344's rule of which
  cancellations are permitted, not here.
- **Where the text has a value**, within the double range of its intermediate steps and apart from the fifth
  family's SEC and CSC gaps (both stated in the function list). g, the call, and a SQRT or a power that is not whole the body divides by are the body's own nodes, so
  F(g) is evaluated over the same doubles as the body. SQRT(g) and g^(3/2) both need g ≥ 0; g·g^e and g/g^e have a
  value wherever g^e does; LN(ABS(g)) wherever g ≠ 0, as 1/g needs. The SEC and CSC gaps of the fifth family carry over.
- **Order.** The body is integrated twice at most: first with the substitution rule off, and only if that fails, again
  with it on, each part the first pass integrated keeping that text. So every body the other rules took keeps its text, and so does each part of a sum, retries included: an outer product's all-factor
  retry, where a constant brings a coefficient back below 10^15, would otherwise lose to substitution on an inner
  product. On the second pass the rule sits after partial fractions for a ratio, and in a product after EXP times SIN
  or COS, the SIN and COS products and the secant rule, before the parts rule. A g of degree 1 is left to the other rules.
  The exponent check above is the one exception.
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
  `symbolic-integral.ts` (exact coefficients, the cycling table, the power rule over a written base), unchanged but
  for the exponent check above.
- `src/engine/functions/symbolic-integral.ts`: tries the rule in `varyingProduct` and for a quotient with x on both sides.

## Tests

- Unit: `substitutionScale` over seeded g and k, after a term is added (judged by cross products), and the edges.
- sympy 1.14.0 cases in `tests/tools/generate_symbolic_integral_reference.py`, regenerated with `uv run`.
- Engine: texts, `#N/A` bodies, a value wherever the body has one as g crosses 0, and generated bodies checked by
  F′ = f and F(b) − F(a) = INTEGRATE.
- A differential run over seeded generated bodies against `origin/main`: every changed answer was `#N/A` on main.
