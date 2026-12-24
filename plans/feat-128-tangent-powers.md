# feat: INTEG.TEXT integrates powers of TAN, COT, SEC, CSC and TANH (#128)

#128 lists "TAN, COT, SEC, CSC, TANH and their powers". The first powers (`plans/feat-128-tangent-functions.md`) and the
squares (`plans/feat-128-tangent-squares.md`) shipped; this family takes the whole powers from 3 to `MAX_TANGENT_POWER`.
The issue stays open for its other families.

## Contract

f(u)ⁿ for f among TAN, COT, SEC, CSC and TANH, a linear u = a·x + b with an exact nonzero slope, and n a whole number
from 3 to `MAX_TANGENT_POWER`, written `^n` or `POWER(…, n)` with an exponent that reads exactly as n. Factors free of x
stand beside it as in the core table.

**Method.** The reduction formulas, two powers at a time:

- ∫tanⁿ = tanⁿ⁻¹/(n − 1) − ∫tanⁿ⁻², from tan² = sec² − 1;
- ∫cotⁿ = −cotⁿ⁻¹/(n − 1) − ∫cotⁿ⁻², from cot² = csc² − 1;
- ∫tanhⁿ = −tanhⁿ⁻¹/(n − 1) + ∫tanhⁿ⁻², from tanh² = 1 − sech²;
- ∫secⁿ = secⁿ⁻²·tan/(n − 1) + (n − 2)/(n − 1)·∫secⁿ⁻², by parts on secⁿ⁻²·sec²;
- ∫cscⁿ = −cscⁿ⁻²·cot/(n − 1) + (n − 2)/(n − 1)·∫cscⁿ⁻².

They end on ∫f⁰ = u (written x, as the slope cancels) or on ∫f¹, the first power's antiderivative already in the table
(the half-angle logarithms for SEC and CSC, the overflow-safe ln cosh for TANH). Every coefficient is exact and divided
by a.

**The text.** Written in powers of the body's own call, `TAN(u)^k`, and `SEC(u)^k*TAN(u)` / `CSC(u)^k*COT(u)`. Each has
a value wherever the body's fⁿ does, so the text does where the body does, within the first power's documented limits.

**What is `#N/A`.** A power past the cap, a negative or fractional one (`TAN(x)^-3`), a polynomial factor
(`x*TAN(x)^3`, which by parts leaves ∫ln cos), a product with another tangent-family call (`TAN(x)^3*SEC(x)`), and a u
that is not linear or not exact. The square keeps its own rule's text.

**Precision.** For `TAN` and `TANH` the terms alternate in sign, so they can cancel near u = 0 where the integral is
small, as the core table's expanded terms do.

## Ground truth

sympy 1.14.0's `integrate`; where sympy leaves a `sec` or `csc` power unintegrated, it is given `1/cos` or `1/sin` to the
same power, and the generator's quad check verifies every value.

## Implementation

- `src/engine/functions/tangent-power-math.ts` (pure): `tangentPowerIntegral(name, n)`, the reduced terms and the base
  integral, exact.
- `src/engine/functions/symbolic-integral-tangent.ts`: `tangentPowerText`, the text over the body's u, divided by a.
- `src/engine/functions/symbolic-integral.ts`: `tangentPowerRule` reads the call, its u and a whole exponent once, and
  writes the square (`tangentSquareText`, the square rule's text moved unchanged into symbolic-integral-tangent.ts, so
  symbolic-integral.ts stays within its line limit) or a power from 3.

## Unchanged behaviour

The square rule moved. Checked by running origin/main and the branch side by side over generated sums of products of
TAN, COT, SEC, CSC, TANH, SIN, COSH, EXP and polynomials, raised to powers including 1, 2, negative, fractional and past
the cap: every sampled body main answered kept its text, and every newly answered one holds a power from 3.

## Tests

- `tests/engine/test_tangentPowerMath.ts`: every name and power up to the cap differentiates back to fⁿ at fixed points.
- sympy cases in `tests/tools/generate_symbolic_integral_reference.py`, regenerated with `uv run`.
- `tests/engine/test_symbolicIntegralTangentPower.ts`: texts, `#N/A` bodies, generated bodies on a branch (F' = f and
  F(b) − F(a) = INTEGRATE) and on any branch (a value wherever the body has one).
