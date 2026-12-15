# feat: INTEG.TEXT integrates the squares of TAN, SEC, CSC and COT (#128, sixth family)

#128 asks for INTEG.TEXT rules beyond the core table. The fifth family (`plans/feat-128-tangent-functions.md`)
integrates TAN, COT, SEC, CSC and TANH of a linear argument and left their squares `#N/A`. This family takes the
squares of TAN, SEC, CSC and COT. The issue stays open for the rest.

## Contract

For a linear u = a·x + b with an exact nonzero slope a, the call written as the body writes it, squared as `^2` or
`POWER(…, 2)` with an exponent that reads exactly as 2:

| Body       | Text            |
| ---------- | --------------- |
| `TAN(u)^2` | `TAN(u)/a - x`  |
| `SEC(u)^2` | `TAN(u)/a`      |
| `CSC(u)^2` | `-COT(u)/a`     |
| `COT(u)^2` | `-COT(u)/a - x` |

1/a and −1/a are written as exact coefficients in front, as in the core table, and are `#N/A` past 10^15.

- **Method.** tan² = sec² − 1 and cot² = csc² − 1, with (tan u)′ = sec² u and (cot u)′ = −csc² u.
- **Where the text has a value.** TAN(u) has one wherever cos u is not 0, as do TAN(u)² and SEC(u)². COT(u) has one
  wherever sin u is not 0, as do COT(u)² and CSC(u)². The argument is u itself, so the argument limit is the body's.
- **Factors free of x** go in front, as in the core table.
- **What is `#N/A`.**
  - Another power (`TAN(x)^3`, `SEC(x)^-2`). Higher powers follow by reduction formulas and could be a later family.
  - A polynomial factor (`x*SEC(x)^2`). It is elementary by parts but needs ln|cos u|, so it is a later family.
  - `TANH(x)^2`, which is x − TANH(u)/a. It is outside the names asked for here.
  - A zero or inexact slope, or a non-linear u, as in the fifth family.
- **Precision.** The text is exact mathematics evaluated in floating point. TAN(u)/a − x cancels where the integral is
  small, near u = 0, as the core table's expanded terms do.

## Sources

The Pythagorean identities and the derivatives of tan and cot (Abramowitz & Stegun §4.3).

## Ground truth

sympy 1.14.0 integrates each square, except that it leaves `sec(2*x + 1)**2` unintegrated. That case is given to
sympy as `1/cos(2*x + 1)**2`, the same function, which it integrates. The generator's quad check verifies every value.

## Implementation

- `src/engine/functions/symbolic-integral-tangent.ts` (pure): `squareAntiderivative(name)` gives the call, its sign and
  whether −u is subtracted; null for any other name.
- `src/engine/functions/symbolic-integral.ts`: `tangentSquareRule` reads a square of a call of a linear u, divides by
  the slope and subtracts x. It is tried for power nodes after the SIN/COS product rule.

## Tests

- Unit: the names taken and refused, and sign·call′(u) − [u] = f(u)² at seeded u.
- sympy 1.14.0 cases in `tests/tools/generate_symbolic_integral_reference.py`, regenerated with `uv run`.
- Engine: texts, `#N/A` bodies, and the squares added to the generated TAN-family bodies, on a branch and on any branch.
