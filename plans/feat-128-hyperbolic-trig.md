# feat: INTEG.TEXT integrates SINH or COSH times SIN or COS (#128)

#128 lists "EXP times SIN or COS (the cyclic by-parts rule), and powers and products of SIN, COS, SINH and COSH". The
cyclic rule and the products within one family shipped; a product with a circular and a hyperbolic factor, such as
`SIN(x)*SINH(x)`, is still `#N/A`. This PR takes one `SINH` or `COSH` of a linear u times one `SIN` or `COS` of a linear
v, alone or times an exact polynomial. The issue stays open for its other families.

## Contract

- **Method.** With W± the pair (S, C) of the cyclic rule for e^(±u), sinh u = (e^u − e^(−u))/2 and
  e^(±u) = cosh u ± sinh u give ∫p·sinh(u)·trig(v) = COSH(u)·(W₊ − W₋)/2 + SINH(u)·(W₊ + W₋)/2, the halves swapped for
  cosh; each pair is written S(x)·SIN(v) + C(x)·COS(v) as the EXP rule writes it. `=INTEG.TEXT(LAMBDA(x,
SIN(x)*SINH(x)))` is `"COSH(x)*(1/2*SIN(x)) - SINH(x)*(1/2*COS(x))"`.
- **Limits.** As the EXP rule: a² + c² and every coefficient below 10^15, the polynomial up to degree 50. A power of
  either call, or a further varying factor that is not polynomial, is `#N/A`; a factor free of x stays as written, and
  a polynomial factor such as `POWER(x,2)` is taken as the polynomial.
- **Domain.** The text's COSH(u) and SINH(u) overflow where the body's own call does; a product of one with its scaled
  wave can still overflow before the terms cancel, as the docs' floating-point limits say.

## Files

- `src/engine/functions/exp-trig-integral-math.ts`: `hyperbolicTrigPolynomials`, from `expTrigPolynomials` at ±a.
- `src/engine/functions/symbolic-integral-waves.ts` (new): the EXP·trig rule moved out of symbolic-integral.ts (its
  line limit) and generalized to SINH and COSH; `callName` and `isTrigName` move with it.
- `src/engine/functions/symbolic-integral.ts`: `waveTools`, the call routed through `growthWaveProduct`.

## Tests

- `tests/engine/test_expTrigIntegralMath.ts`: the derivative identity over generated exact p and slopes, and the edges.
- `tests/engine/test_symbolicIntegral.ts`: texts, `#N/A` shapes, two generated shapes (F′ = f and INTEGRATE).
- sympy cases in the generator; fixture regenerated.
- Behaviour kept: base and branch side by side over generated products of EXP, SIN, COS, SINH and COSH: no answered
  text changed, and every new answer is a hyperbolic times a circular call, F′ = f at points on both sides of 0.
