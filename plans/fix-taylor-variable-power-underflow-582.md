# fix: TAYLOR of a variable power whose start is below the normal doubles (#582)

## Finding

A variable power f^g runs as EXP(g·LN f). Where f₀^g₀ is below the normal doubles, that EXP starts from a rounded
e^(g₀·ln f₀) that kept few digits or none and multiplies every coefficient by it, so `(1E-200+x)^(2+x)` answered 0, 0
for 0, 2E−200. Where LN f's later coefficients overflow, the answer was `#NUM!`, and the factored route
(`recoveredVariablePower`) declined it, since it takes only normal coefficients (`vouchedAnswer`). The EXP-only fix
(#611) left this out: its scaled EXP would read LN f and the product g·LN f, both rounded, as exact.

## Fix

The factored route f^m·EXP((g − m)·LN f) already carries a bound through LN f, the product and the EXP. Where the root
is a power of two exact polynomials expanded at 0 (the gate `recoveredPower` used, now `exactPowerOf`), the exponent
starts at m = 0, 1 or 2, and f₀^m is below the normal doubles, `underflowedVariablePower` takes every coefficient from
that route, rounded once, where each is within 2^-40 of itself and below the largest double. Below the normal doubles a
coefficient stands within 2^-40 of itself plus one step of the grid, as `scaledRecurrence` lets it for the root EXP: `scaledPart` is that
rule over the answer's positions of the interleaved recurrence. As for the root EXP, this runs whatever the plain answer,
since the symptom is a finite series of wrong zeros.

## Left out

- A power another operation reads keeps the plain coefficients: a later division or difference would lift a
  coefficient's lost digits, as for the root EXP.
- An exponent starting at a value other than 0, 1 or 2 keeps the plain route: the factored route's start power is a
  Cauchy product, and a fractional or larger start needs its own bounded start.

## Tests

- mpmath references (generate_taylor_variable_power_reference.py's UNDERFLOW_CASES), subnormals rounded once on the
  grid: the issue's power in both spellings, a subnormal start, a base whose square is subnormal, a start power 1 on a
  subnormal base, and a case pinned `#NUM!` before.
- Left plain: a power a later step reads, a nonzero centre, a base a rounded quotient formed, a parameter spelled POWER;
  the route declines a normal start and an exponent starting at 2.5 or 3.
- Generated: the base 2^(−q)·u to the power g equals 2^(−2q)·EXP(g·LN u − q·ln 2·(g − 2)), worked on the plain route
  in the normal doubles.
