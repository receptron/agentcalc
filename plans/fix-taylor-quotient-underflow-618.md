# fix: TAYLOR's division lifts a coefficient lost to underflow (#618)

## Finding

`divideSeries` works q_k = (a_k − Σ_{j≥1} b_j q_{k−j}) / b₀ and takes every coefficient of a and b as exact. A coefficient
that underflowed reads 0 (or a subnormal with few digits), and a small b₀ lifts that loss: x·x at 1E-200 keeps 0 for its
constant 1E−400, so x·x/x answers 0, 2, −1E200 where the series is 1E−200, 1, 0. A subnormal b₀ (`1E-20/(x*x)` at
1E-160) divides by a start that kept few digits.

## Fix

A pure check, `keepsUnderflowedDigits` (taylor-quotient-underflow.ts): every coefficient of a or b below the normal
doubles is taken as possibly off by a bound on underflow loss, and that loss is carried through q·b = a to a bound on each
quotient coefficient, on logs of magnitudes so nothing leaves the doubles. The quotient is null (`#NUM!`) where the bound
on a normal coefficient exceeds 2^−40 of it, or where b₀'s own possible loss is half of it or more.

A 0 or below-normal quotient coefficient is not judged: a true 0 is common (a constant numerator's zeros, an odd
function's even terms) and its bound cannot tell it from a lost one; refusing it refused `1/(1+1E10*x^2)` at order 5.

## Left out

- A wrong 0 that a product lifts by a constant (`x*x/1E-200` at 1E-200 is 0, 2, 1E200) is the product caveat already
  documented for #584, and the quotient leaves it as a product does.
- A coefficient that is normal but wrong for an earlier underflow, fed to a later division, is read as exact, as every
  rounded normal coefficient is.

## Tests

tests/engine/test_taylorQuotientUnderflow.ts: the issue's formulas and a subnormal divisor start refused; true zeros
beside ordinary divisors kept; a generated property (TAYLOR_QUOTIENT_SEED) that where the check keeps a quotient, adding
the assumed loss to its below-normal inputs moves no normal coefficient past the limit.
