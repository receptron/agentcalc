# feat: INTEG.TEXT integrates EXP times SIN or COS (#128, second family)

#128 asks for INTEG.TEXT rules beyond the core table. Its first family (logarithms and inverse functions) is in
`plans/feat-128-inverse-functions.md`. This plan is the second family: an exponential times a sine or cosine. The issue
stays open for the rest.

## Contract

For linear u = a·x + b and v = c·x + d with exact coefficients, a ≠ 0 and c ≠ 0:

| Body            | Text                                           |
| --------------- | ---------------------------------------------- |
| `EXP(u)*SIN(v)` | `EXP(u)*(a/(a²+c²)*SIN(v) - c/(a²+c²)*COS(v))` |
| `EXP(u)*COS(v)` | `EXP(u)*(c/(a²+c²)*SIN(v) + a/(a²+c²)*COS(v))` |

- The two factors may come in either order.
- **Factors free of x.** They go in front, multiplied together in the body's order, as in the core table:
  `3*SIN(x)*EXP(x)` is three times the text for `EXP(x)*SIN(x)`.
  - `y*EXP(x)*y*SIN(x)` is written `y*y*(…)`, as the core table writes `y*x*y*EXP(x)`. So `y*y` can overflow
    where the body's interleaved product does not. This is the core table's documented order, not changed here.
- **Zero slope.** A zero slope, as in `EXP(0*x + 1)*SIN(x)`, is `#N/A`, just as `EXP(0*x + 1)` and `x*EXP(0*x + 1)` are
  in the core table. The linear-call reader takes only u of degree 1. The pure coefficient function still accepts a
  single zero slope, and declines only (0, 0).
- **Calls kept as written.** `EXP(u)` and `SIN(v)` or `COS(v)` are the body's own nodes, so the text has a value
  wherever the body does. The only step the text adds is multiplying EXP(u) by a sum of bounded terms.
- **Exact coefficients.** a, c, a² + c² and both written coefficients must keep every numerator and denominator below
  10^15, or the answer is `#N/A`, as in the core table.
- **What is `#N/A`.**
  - A polynomial times both factors, such as `x*EXP(x)*SIN(x)`. That is a later family.
  - Two trigonometric factors (`EXP(x)*SIN(x)*COS(x)`) and two exponential factors.
  - `c^x` times SIN or COS, and SINH or COSH times SIN or COS.
  - A slope that is not exact, the same as in the core table.
- **Precision.** The text is the exact antiderivative evaluated in floating point. EXP(u) overflows exactly where the
  body's EXP(u) does.

## Sources

The formulas are the standard pair from integrating by parts twice. They are also checked by differentiating:
(e^u·(k_s·sin v + k_c·cos v))′ = e^u·((a·k_s − c·k_c)·sin v + (c·k_s + a·k_c)·cos v).

## Implementation

- `src/engine/functions/exp-trig-integral-math.ts` (pure): `expTrigCoefficients(a, c, trig)` gives the SIN and COS
  coefficients, or null when a and c are both 0.
- `src/engine/functions/symbolic-integral.ts`: `varyingProduct` tries the pair when exactly two cycling factors are
  present, one EXP and one SIN or COS, with no other factor in x.

## Tests

- sympy 1.14.0 cases in `tests/tools/generate_symbolic_integral_reference.py`, regenerated with `uv run`.
- Text shapes, plus the `#N/A` bodies above.
- Generated pairs: the derivative at random points (by DERIV.TEXT) and INTEGRATE's value on an interval.
- Unit tests for the pure function in both directions: the derivative identity over seeded exact slopes, and
  (0, 0) declined.
