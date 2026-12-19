# feat: INTEG.TEXT integrates TAN, COT, SEC, CSC and TANH (#128, fifth family)

#128 asks for INTEG.TEXT rules beyond the core table. The earlier families are in `plans/feat-128-*.md`. This one
takes TAN, COT, SEC, CSC and TANH of a linear argument. The issue stays open for the rest.

## Names read

DERIV.TEXT's parser reads TAN, COT, SEC, CSC and TANH, so all five are in. COTH, SECH and CSCH are not read by
DERIV.TEXT (`#VALUE!`), so they stay out, as ACOT did in the first family.

## Contract

For a linear u = a·x + b with an exact nonzero slope a, written as the body writes it:

| Body      | Text                                      |
| --------- | ----------------------------------------- |
| `TAN(u)`  | `-LN(ABS(COS(u)))/a`                      |
| `COT(u)`  | `LN(ABS(SIN(u)))/a`                       |
| `CSC(u)`  | `LN(ABS(TAN(u/2)))/a`                     |
| `SEC(u)`  | `LN(ABS(TAN(u/2 + PI()/4)))/a`            |
| `TANH(u)` | `(ABS(u) + LN((1 + EXP(-ABS(u))^2)/2))/a` |

1/a is written as an exact coefficient in front, as in the core table, and is `#N/A` past 10^15.

- **Why these forms.**
  - ln|csc u + cot u| and ln|sec u + tan u| subtract two numbers near 1/ε at a distance ε from a pole, so they lose
    digits there. The half-angle forms do not: they are tan of a small number. ln|tan(u/2)| needs no constant, but
    SEC's needs π/4, written `PI()/4`.
  - ln cosh u overflows through COSH for large |u|, where TANH still has a value. |u| + ln((1 + (e^(−|u|))²)/2) is
    the same function and stays finite; e^(−|u|) is squared rather than written e^(−2|u|), since −2|u| overflows at
    the largest doubles.
- **Where the text has a value.** It has one wherever the body does, with two documented gaps:
  - TAN, COT: COS(u) or SIN(u) is not 0 where the body has a value.
  - CSC: TAN(u/2) is 0 only at u = 0, where CSC has no value. But the engine's arithmetic rounds a result below the
    smallest normal double to 0, so u/2 is 0 when |u| is below twice that number (`CSC(1E-308)`, where CSC is huge).
    There the text is `#NUM!`. Every form without the half angle, such as ln|sin u| − ln(1 + cos u), cancels near
    u = π instead, at points far more common, so the gap is documented rather than closed.
  - SEC: TAN(u/2 + π/4) is 0 only where u/2 + π/4 rounds to 0. That happens only at the double nearest −π/2, such as
    `-PI()/2`, where SEC is huge. There the text is `#NUM!`.
  - The argument limit: the text's SIN, COS and TAN take u, u/2 or u/2 + π/4. None of these passes 2^27 unless u does.
- **What is `#N/A`.**
  - A polynomial times one of these (`x*TAN(x)`). Its antiderivative is not elementary.
  - A power (`TAN(x)^2`, `SEC(x)^2`), a product with another call (`TANH(x)*COS(x)`), a zero or inexact slope, a
    non-linear u. Squares are elementary and could be a later family.
- **Precision.** The text is exact mathematics evaluated in floating point.

## Sources

The standard antiderivatives of the circular functions (Abramowitz & Stegun §4.3) and the half-angle identities
csc u + cot u = 1/tan(u/2) and sec u + tan u = tan(u/2 + π/4) (same section). For tanh, ln cosh u =
|u| + ln((1 + e^(−2|u|))/2) follows from cosh u = e^|u|·(1 + e^(−2|u|))/2.

## Implementation

- `src/engine/functions/symbolic-integral-tangent.ts` (pure): `isTangentName` and `tangentAntiderivative(algebra,
name, u)`.
- `src/engine/functions/symbolic-integral.ts`: `tangentRule` divides by the slope; `callRule` calls it for a lone call
  only, so a polynomial factor stays `#N/A`.

## Tests

- Unit: the names taken and refused, and G′ = f by central differences at seeded u across many branches.
- sympy 1.14.0 cases in `tests/tools/generate_symbolic_integral_reference.py`, regenerated with `uv run`. sympy's own
  antiderivative of TANH loses digits over a very wide interval (the generator's quad check caught it), so the
  far range is tested in the engine tests instead.
- Engine: texts, the digits near the poles of SEC and CSC, TANH past COSH's range, `#N/A` bodies; generated bodies on a
  branch (F′ = f and F(b) − F(a) = INTEGRATE) and on any branch (a value wherever the body has one).
