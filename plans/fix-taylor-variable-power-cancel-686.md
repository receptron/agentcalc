# fix: TAYLOR of a variable power from a small normal start (#686)

## Finding

`=TAYLOR(LAMBDA(x,(1E-100+x)^(2+x)),0,3)` answers 1E−200, 2E−100, 1 off in their 14th digit and 0 for −228.758509299405.
The plain route EXP(g·LN f) starts from e^(g₀·ln f₀) rounded from a large exponent, and LN f's coefficients grow like
(f₁/f₀)^k, so EXP sums terms far larger than the coefficient that cancel to it. The factored route
f^m·EXP((g − m)·LN f) (`recoveredVariablePower`) answers all of the issue's cases within its bound, but it was tried only
where the plain answer was not finite.

## Fix

- `correctedVariablePower(base, exponent, plain)` in `taylor-variable-power-math.ts`: the factored route's series where
  it vouches for every coefficient (within 2^-40 of itself) and some plain coefficient lies more than 2^-39 of the
  factored one away, which puts the plain one more than the route's bound from the true value. Otherwise null.
- `taylorCoefficients` asks it for a finite plain answer, under the same gate as the overflow route: the whole formula a
  power of two exact polynomials at 0, the exponent starting at 0, 1 or 2. Elsewhere, and where the plain coefficients
  agree, they stand bit for bit.

## Not covered

- A power another step reads (`0.5*(1E-100+x)^(2+x)`), a nonzero centre, an exponent starting elsewhere: as for the
  overflow route.

## Checked

- `tests/tools/generate_taylor_variable_power_cancel_reference.py` (mpmath, 800 digits) writes the issue's formulas and
  drawn small-start powers. Every case whose coefficients are normal doubles answers within 2^-40 of mpmath; on main a
  share of them fail.
- Ordinary series keep the plain coefficients (generated). Raising the threshold to 1/2 or lowering it to 0 each fails a
  test.
