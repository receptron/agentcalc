# fix: a choice answers a table only where an argument other than a one-value held value may (#866)

## Finding

A drawn decider is held ahead as `LET.VALUE(n)`, as a LET name is. A choosing function (`IF`, `CHOOSE`, `SWITCH`,
`IFS`, `IFERROR`, `IFNA`) was said to "may answer a table" whenever any array operand stood in any of its arguments,
and `LET.VALUE(n)` is one. So in `ABS(IF(RAND()<2,A11,A1)&"!")` the choice made `ABS` an elementwise call: its lift
probe calculated the argument, got `#VALUE!`, gave up, and `ABS`'s handler calculated the argument again. An error
operand that does not draw is not kept for the handler (`operandKeeper`), so each nested level read its argument twice
and the work doubled per level.

## Rule

A held value marked as answering one value (`oneValueHolds.ts`, #727) has, by its mark, a text in which no array
operand stands. Wherever it stands in a choice's arguments it is no array operand of the choice, so the choice may
answer a table only where another argument may, as with that text written in place. `liftedOperands` already decides
such a choice without a lift.

The arguments are scanned once, as on main: a second scan per choice would repeat at each nested choice and compound.

## Scope

- In: a choosing call with a marked held value (a LET name bound to one value, a drawn decider held in a formula) in
  any argument, in any reader of `CALL_NAMES.answersTable`.
- Out, unchanged: an unmarked hold (a LAMBDA's parameter, AGGREGATE's held values), a held table, and a choice with a
  range, array or other table-answering argument. The error-operand keeping rule is unchanged.

## Tests

`tests/engine/test_heldDeciderErrorNesting.ts` counts the wrapper's handler runs over a nest of `ABS` / `INT` around
choices of references decided by draws, and by a LET name bound around the nest (deciding, and as an answer): one run
per level. It also counts how often telling whether a nest of choices answers a table asks about the call inside:
once, as on main.
