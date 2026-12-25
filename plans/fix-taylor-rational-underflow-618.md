# fix: TAYLOR's rational arithmetic lifts a coefficient lost to underflow (#618)

## Finding

The plain recurrences for +, −, ·, / and whole powers take every coefficient they read as exact. A coefficient or term
that falls below the normal doubles keeps 0 or a subnormal with few digits, and a later division or a large factor lifts
that loss: x·x at 1E-200 keeps 0 for its constant 1E−400, so x·x/x answers 0, 2, −1E200 where the series is 1E−200, 1, 0. The loss can also happen inside the operation (a quotient term b_j·q_{k−j} or a quotient coefficient below the
normal doubles, `1E-300/(1E-150+1E-200*x)` at 0), so an operand check alone is not enough.

## Fix

taylor-rational-bounds.ts (pure). Every node offers consumers a view: its answered coefficients, which of them may be
taken as the plain route takes them ("trusted"), and a bounded series (rangeKeptRecurrence's scaled value with an error
bound, which neither underflows nor overflows), worked only when asked for.

At each +, −, ·, / (`rangeKeptOperation`) and whole power up to 64 (`rangeKeptPower`), coefficient k is tainted where
the plain recurrence read an untrusted operand coefficient (a sum its own index, the others every index up to k), or
formed a product below the normal doubles (judged on the plain doubles it multiplied), or comes after a tainted
coefficient of a quotient or power. A quotient also loses a coefficient below the normal doubles, or a 0 from a nonzero
numerator. A power from a start of 0 is formed by repeated squaring, so every product of those steps is checked. From
any other start powerSeries already takes the exact route past a lost product, so the guard judges only its zeros: p₀ =
0 stands for the nonzero a₀^n, and a later 0 is read exactly only where its plain step formed every product without
losing bits below the normal doubles and summed them to exactly 0 reading only coefficients themselves read exactly (the
plain route's own cancellation, kept as it left it); any other 0 is answered as 0 and read by later operations through
its bound. With nothing tainted the plain answer stands and nothing is bounded. Otherwise an untainted coefficient is
the plain one, carried as exact. A tainted one is #NUM! where its bound cannot vouch for it (within 2^−40 of itself,
or within half the smallest subnormal of 0); the bound rounded once where the bound shows the plain value off (farther
than 2^−40 of itself, or half a grid step below the normals, from every value it allows); and its plain value
otherwise. A tainted coefficient is trusted only where it is normal, is its bound's rounded centre and the bound holds
it within its own rounding (one ulp), or where it is exactly its bound; any other is read through its bound by later operations,
so a power cannot lift what a kept value lost. The power recurrence itself (`plainPower`) takes its exact route where a
step's quotient by k·a₀ rounds below the normal doubles, by the same rule: each such quotient's loss (at most half
the smallest subnormal) is carried through every later step that reads it with a nonzero weight and base coefficient,
and a coefficient takes the exact value only where that carried loss can move it by more than 2^−40 of itself and its
plain value lies more than 2^−40 (below the normals, one step of their grid) from the exact one; every other
coefficient keeps its plain rounding, so a sibling worked plainly still cancels it. A power's 0 that reads such a
quotient stays the plain route's own cancellation where the carried loss is below its step's rounding of its largest
term. The guard's test of a power's 0 as its own cancellation reads
the same terms, and sums the step leaving out each term whose earlier coefficient is 0, so a weighted term past the
doubles that a 0 multiplies does not make it NaN.

Products and quotients skip their per-term check where the smallest nonzero coefficients of the two series multiply to
a normal double; a power's step products (whole exponent) where the smallest nonzero base coefficient is normal and
times the smallest nonzero power coefficient stays normal; a power from a start of 0 skips replaying its squaring where
n times the base's finest binary place is at least the smallest normal exponent, since every product the squaring forms
is a multiple of that power of 2; and a power's 0 whose every step term reads a 0 is its own cancellation without
summing the step. Each skip answers as the full check does: with every skip turned off, the code answers bit for bit
as with them on, over generated formulas run beside each other.

taylor-mode.ts runs every node's plain answer through this guard (`rangeGuard`): negation and an IF's picked arm take
their operand's view; a power qualifies where the evaluator's `settled` predicate proves its exponent constant; any other
node is trusted and taken as exact.

## Left out

- A function's own recurrence losing a coefficient to underflow (`LN(1E-100+1E-250*x)` keeps 0 for −5E−301) enters as
  exact; filed as #632.
- The bounds are independent, so correlated tiny terms that cancel (`x*x/x` at 1E−200 to order 2, `(x*x)/(x*x)` at
  1E−160, `(x*x-x*x)*1E300` at 1E−200) are #NUM!. So are twins where only one read such a loss: its bound holds the
  true value while the twin is taken at its rounding, so roundings that cancel in plain arithmetic no longer do
  (`(2^100+2^(-530)*x+1.6*x^3)^2-(2^100+1.6*x^3)^2` at 0, which main answers). Settled with the reviewer in round 14:
  a refusal there is accepted, where a trust rule that kept them answered let nested powers return wrong values.
- A coefficient the plain recurrence formed by cancellation keeps that rounding, as before, except within a quotient
  past a tainted step, which bounds every later step (`(2^(-1030)+x+x^3)/(1+x^2)` at 0 is #NUM!).
- A bound past the range the bounded series carry is #NUM!, as a power of a power can reach (`(x^64)^64` at 1E−200,
  which main answers 0, 0).

## Tests

tests/engine/test_taylorRationalUnderflow.ts: recovered, unchanged and refused fixtures, one per rule (mutating a rule
turns the suite red, except the ones listed as surviving in the PR's triage), and a property over drawn formulas against mpmath references
(tests/tools/generate_taylor_rational_underflow_reference.py): every answer is #NUM! or within 2^−39 of its
coefficient's scale, and most are answered.
