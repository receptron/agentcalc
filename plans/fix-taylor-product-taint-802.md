# fix: a TAYLOR product checks only the steps that read a loss (part of #802)

## Problem

`rangeKeptOperation` checks a product's coefficients with #618's prefix taint: every step from the first operand
coefficient not vouched for is checked against its bound. A step that reads no loss is then checked too, and the bound
cannot vouch for a normal-sized cancellation such as 6 − 6, so `(1E-200*1E-200*x+x^2)*2*3-6*x^2` at 0 is `#NUM!`.

## Design (settled with Codex before coding; consultation posted on #802)

Codex recommended products first, then whole powers, each in its own PR, with function calls kept out of #835's grammar
until #737 makes a function's view see its recurrence's internal losses.

- A product coefficient c_k is checked where it formed a term below the normal doubles (`plainLossAt`), or a term
  a_j·b_{k−j} reads a loss (#835's `termReadsLoss`): one factor is not vouched for and the other does not absorb it.
- Absorption is #835's: an exact 0 (vouched, plain 0) absorbs only a factor whose bound a step can work with.
- Everything else is #835's: `trusted` still chooses the bounds and what is bounded; checked coefficients are capped to
  #618's tainted ones (`keptFrom`); strict readers and formulas outside the grammar keep #618's refusals.

## Tests

`tests/engine/test_taylorRationalUnderflow.ts`, block "TAYLOR's product reads a loss only through the terms of its steps":

- answered: the cancellation in both factor orders and under a sum, an exact subnormal lifted to a normal value, a
  product's own underflowed term that rounds to 0, a product of a narrowed quotient;
- refused: a lost coefficient lifted through a term, two lost zeros, 0 times a factor with no bound, a lifted lost
  coefficient read at its own index, a product's own underflowed term lifted, a square reading its lost x², and two
  formulas outside the grammar (one with a SIN whose plain x⁵ is wrong).

Mutation-checked: dropping the own-loss flag, absorption, the bound condition on absorption, the lost condition on an
exact 0, reverting to the prefix, reading `trusted` instead of `vouched`, and reading only one term each turn the suite red.

Differential against main over generated products (seeds in the PR description): no number main answered changes, and no
number becomes `#NUM!`. A few newly answered coefficients differ from exact arithmetic: each is a lost value absorbed into
a normal-sized sum and then cancelled, which main answers the same way once the subnormal is replaced by a normal value
(ordinary rounding, outside the underflow guard, as #835 found for quotients).
