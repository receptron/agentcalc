# fix: TAYLOR's rational arithmetic lifts a coefficient lost to underflow (#618)

## Finding

The plain recurrences for +, −, · and / take every coefficient they read as exact. A coefficient or a term that falls
below the normal doubles keeps 0 or a subnormal with few digits, and a later division or a large factor lifts that loss:
x·x at 1E-200 keeps 0 for its constant 1E−400, so x·x/x answers 0, 2, −1E200 where the series is 1E−200, 1, 0. The loss
can also happen inside the operation (a quotient term b_j·q_{k−j} or a quotient coefficient below the normal doubles,
`1E-300/(1E-150+1E-200*x)` at 0), so an operand check alone is not enough.

## Fix

taylor-rational-bounds.ts (pure) carries, beside each node's plain series, a bounded series (rangeKeptRecurrence's
scaled value with an error bound, which cannot underflow or overflow) and which coefficients consumers may take as the
plain route takes them ("trusted"): a normal double, or a value its bound allows.

At each +, −, · and / (`rangeKeptOperation`), coefficient k is tainted where the plain recurrence read an untrusted
operand coefficient (a sum its own index, a product or quotient every index up to k, a quotient its own earlier
coefficients), or formed a product term below the normal doubles, or a quotient coefficient there. An untainted
coefficient is the plain one, and is carried as exact, as the plain recurrences take it. A tainted one is the bounded
coefficient rounded once where it is within 2^−40 of itself, or within half the smallest subnormal of 0; otherwise the
answer is #NUM!. Negation, whole powers up to 64 and an IF's picked arm carry their operand's bounds; any other node
enters as its plain coefficients taken as exact.

taylor-mode.ts runs every node's plain answer through this guard (`rangeGuard`).

## Left out

- A function's own recurrence losing a coefficient to underflow (`LN(1E-100+1E-250*x)` keeps 0 for −5E−301) enters as
  exact; filed as #632.
- The bounds are independent, so correlated tiny terms that cancel (`x*x/x` at 1E−200 to order 2, `(x*x)/(x*x)` at
  1E−160) are #NUM!.
- A coefficient the plain recurrence formed by cancellation keeps that rounding, as before.

## Tests

tests/engine/test_taylorRationalUnderflow.ts: recovered, unchanged and refused fixtures, and a property over drawn
formulas against mpmath references (tests/tools/generate_taylor_rational_underflow_reference.py): every answer is #NUM!
or within 2^−39 of its coefficient's scale, and most are answered.
