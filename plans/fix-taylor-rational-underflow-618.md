# fix: TAYLOR's rational arithmetic lifts a coefficient lost to underflow (#618)

## Finding

The plain recurrences for +, −, ·, / and whole powers take every coefficient they read as exact. A coefficient or term
that falls below the normal doubles keeps 0 or a subnormal with few digits, and a later division or a large factor lifts
that loss: x·x at 1E-200 keeps 0 for its constant 1E−400, so x·x/x answers 0, 2, −1E200 where the series is 1E−200, 1, 0. The loss can also happen inside the operation (a quotient term b_j·q_{k−j} or a quotient coefficient below the
normal doubles, `1E-300/(1E-150+1E-200*x)` at 0), so an operand check alone is not enough.

## Fix

taylor-rational-bounds.ts (pure). Every node keeps its plain coefficients and offers consumers a view: which of them
may be taken as exact ("trusted"), and a bounded series (rangeKeptRecurrence's scaled value with an error bound, which
neither underflows nor overflows), worked only when asked for.

At each +, −, ·, / (`rangeKeptOperation`) and whole power up to 64 (`rangeKeptPower`), coefficient k is tainted where
the plain recurrence read an untrusted operand coefficient (a sum its own index, the others every index up to k), or
formed a product below the normal doubles (judged on the plain doubles it multiplied), or comes after a tainted
coefficient of a quotient or power. A quotient also loses a coefficient below the normal doubles, or a 0 from a nonzero
numerator; a power, a step whose quotient by k·a₀ rounds inexactly below the normal doubles. A power from a start of 0
is formed by repeated squaring, so every product of those steps is checked. From any other start powerSeries already
takes the exact route past a lost product, so the guard judges its zeros: p₀ = 0 stands for the nonzero a₀^n, and a
later 0 is read exactly only where its plain step formed every product without losing bits below the normal doubles and
summed them to exactly 0 reading only coefficients themselves read exactly (the plain route's own cancellation); any
other 0 is read by later operations through its bound. With nothing tainted nothing is bounded unless a consumer reads a
power's 0 through its bound.

The rule is what is permitted, settled with the reviewer in round 15 after rounds 7–15 each found one more consumer
(twins, comparisons, exponents) that mixed a replaced value with plain ones: no value is ever replaced. A tainted
coefficient keeps its plain value where its bound vouches for it (within 2^−40 of itself, or within half the smallest
subnormal of 0) and does not show it off (farther than 2^−40 of itself, or half a grid step below the normals, from every
value it allows); otherwise the node is refused. A tainted coefficient is trusted only where it is normal, is its
bound's rounded centre and the bound holds it within its own rounding (one ulp), or where it is exactly its bound; any
other is read through its bound by later operations, so a power cannot lift what a kept value lost.

taylor-mode.ts runs every node's plain answer through this guard (`rangeGuard`), which records refused nodes. Negation
and an IF's picked arm take their operand's view and refusal; a power qualifies where the evaluator's `settled` predicate
proves its exponent constant; any other node is trusted and taken as exact. A node that reads a child as a plain double
(`readsRefusedChild`: everything except an operation's operands, the base of a whole power from 1, a negation's operand and an IF's arms)
is #NUM! where that child was refused, checked in the order the node reads its children and before it reads anything else (an IF picks no arm from a
refused condition; a power reads its base, then its exponent, and settles no exponent that is refused or an error), and so is a refused root. A quotient whose divisor's bound reaches 0 has no bound, so every later bound read through it is unbounded. Every answer is therefore the plain route's, which is
main's, or #NUM!.

Products and quotients skip their per-term check where the smallest nonzero coefficients of the two series multiply to
a normal double; a power's step products (whole exponent) where the smallest nonzero base coefficient is normal and
times the smallest nonzero power coefficient stays normal; a power from a start of 0 skips replaying its squaring where
n times the base's finest binary place is at least the smallest normal exponent, since every product the squaring forms
is a multiple of that power of 2; and a power's 0 whose every step term reads a 0 is its own cancellation without
summing the step. Each skip answers as the full check does: with every skip turned off, the code answers bit for bit
as with them on, over generated formulas run beside each other.

## Left out

- A function's own recurrence losing a coefficient to underflow (`LN(1E-100+1E-250*x)` keeps 0 for −5E−301) enters as
  exact; filed as #632.
- No lost value is recovered: where the bound shows the plain value off, the answer is #NUM! rather than the bound's
  value (`x*x/x` at 1E−200 to order 1, `EXP(x*x/x)` there). Settled with the reviewer in round 15 (#618's symptom is a
  wrong number; a recovery is a separate improvement).
- The bounds are independent, so correlated tiny terms that cancel (`(x*x)/(x*x)` at 1E−160, `(x*x-x*x)*1E300` at
  1E−200) are #NUM!. So are twins where only one read such a loss: its bound holds the true value while the twin is
  taken at its rounding (`(2^100+2^(-530)*x+1.6*x^3)^2-(2^100+1.6*x^3)^2` at 0, and twin powers whose recurrence rounded
  a quotient below the normals, which main answers). Accepted with the reviewer in rounds 14 and 15.
- A coefficient the plain recurrence formed by cancellation keeps that rounding, as before, except within a quotient
  past a tainted step, which bounds every later step (`(2^(-1030)+x+x^3)/(1+x^2)` at 0 is #NUM!).
- A bound past the range the bounded series carry is #NUM!, as a power of a power can reach (`(x^64)^64` at 1E−200,
  which main answers 0, 0).

## Tests

tests/engine/test_taylorRationalUnderflow.ts: answered, unchanged and refused fixtures, one per rule (mutating a rule
turns the suite red, except the ones listed as surviving in the PR's triage), and a property over drawn formulas against mpmath references
(tests/tools/generate_taylor_rational_underflow_reference.py): every answer is #NUM! or within 2^−39 of its
coefficient's scale, and most are answered.
