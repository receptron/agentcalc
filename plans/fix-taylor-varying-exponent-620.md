# fix: TAYLOR of a power whose exponent varies past the order kept (#620)

## Finding

`power` in taylor-rules.ts took the constant-power recurrence whenever the exponent's truncated series was constant
(`isConstantSeries`). An exponent such as x³ at 0 to order 2 passes that test though it varies near x0, so
`(-1)^(x^3)` answered 1, 0, 0 where the function has no real value on either side of 0. The same holds for a base that
meets 0 at x0 and varies (`x^(2+x^3)` answered 0, 0, 1; it is negative to the left of 0).

## Fix

`power` takes each side's steadiness. For a power's operands the walk reads `settled`: `walk.steady` (free of the
variable, a comparison, or built only of those), or an `IF` by the arm it picks near x0, or a `SIGN` (it answers only at
a nonzero start), or built only of those; an unpicked arm is never visited. The constant-power route is permitted where
the exponent is settled, or the base is above 0 at x0 (b^g = EXP(g·LN b) is then analytic and its truncated series is
that of the constant power), or the base is settled and evaluates to 0. Otherwise the EXP(g·LN f) route runs, which is
#NUM! for a base at or below 0, the answer an order that sees the exponent vary already gives. A varying base meeting 0
changes sign there or, touching 0 ((x²)^(x³)), carries a logarithmic term.

`^` and `POWER` are dispatched in taylor-mode.ts, where the nodes are known; `POWER` leaves `SERIES_RULES`.

## Left out

`settled` is syntactic past IF and SIGN, so an exponent the engine cannot establish as constant (`1+0*x`) or a base built from the
variable that is 0 throughout (`x-x`) is refused, as an IF's condition is.

## Tests

tests/engine/test_taylorVaryingExponent.ts: the issue's formulas and siblings refused; steady exponents, positive bases,
a settled 0 base, IF-picked and SIGN exponents kept; nested powers refused; a generated property on `power` that steadiness only ever refuses, never changes a value, and
refuses exactly an unsteady exponent's power of a base at or below 0 that is not a steady 0.

A side-by-side run of main and this branch over generated TAYLOR formulas (powers, POWER calls and the other
arithmetic operators, three points, orders 1 to 3) differed only where the branch answers #NUM! for such a power.
