# Fix: AGGREGATE's array form calculates k again after telling its kind (#196, in part)

## Problem

For `AGGREGATE(14,4,A1:A4,1+1)` the fourth argument k was calculated by `referenced` (to tell its kind), again by
`liftedFourth` (to see whether it answers a table to lift over), and again by `numberArg` in `overArray`. A volatile k
was drawn three times, and the answer came from the last draw.

## Change

- `readFourth` reads the fourth argument once through `referenced`. When that reading calculated a value, `liftedFourth`
  uses it (still only where the context has `evaluateValue`, as before), and `overArray` reads k from it through the
  same rule `numberArg` applies (`numberWritten`, `toScalarNumber`).
- Otherwise k is read as on main: a reference, a k that answers a table and is not lifted, and an error reading.
  `referenced` answers one kind for a returned error, a caught throw and a failed reference, so a calculated error
  cannot be kept as the value read yet; that is #233.

## Scope

- The reads AGGREGATE makes after `referenced` has calculated k's value. `referenced` itself may calculate parts of k
  before that (a choice's condition, a LET it cannot inline): #233.
- The array form's k (functions 14 to 19). The reference form (functions 1 to 13) hands its arguments' text to the
  function it runs, which calculates them itself; that stays.
- The evaluator's checks before a call are #228.
- Answers are unchanged for a k that gives the same value whenever it is calculated. A volatile k whose value
  `referenced` calculated in one piece now answers from that calculation, where main answered from a later one.

## Tests

- `tests/engine/test_aggregateKReadOnce.ts`: a context records every calculation of k and answers a different value on
  each; LARGE, SMALL and a lifted LARGE read k once and answer from that read (red before this change).
- Differential run (old `aggregate.ts` beside the new one over generated AGGREGATE formulas on a sheet: every function
  number, every option, arrays from references, computations, constants and unions, and k as literals, computations,
  text, logicals, errors, references, OFFSET, INDEX, tables and LAMBDA calls): identical answers.
