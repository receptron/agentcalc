# fix: a choice decided by a one-value held value answers a table only where an answer may (#866)

## Finding

A drawn decider is held ahead as `LET.VALUE(n)`, as a LET name is. A choosing function (`IF`, `CHOOSE`, `SWITCH`,
`IFS`, `IFERROR`, `IFNA`) was said to "may answer a table" whenever any array operand stood in any of its arguments,
and `LET.VALUE(n)` is one. So in `ABS(IF(RAND()<2,A11,A1)&"!")` the choice made `ABS` an elementwise call: its lift
probe calculated the argument, got `#VALUE!`, gave up, and `ABS`'s handler calculated the argument again. An error
operand that does not draw is not kept for the handler (`operandKeeper`), so each nested level read its argument twice
and the work doubled per level.

## Rule

`liftedOperands` already decides a choice whose deciders are held values marked as answering one value
(`oneValueHolds.ts`, #727) as their text written in place: without a lift. The choice's own table answer now follows
the same rule: such a decider is no array operand of the choice, so the choice may answer a table only where another
argument may (a range answer still does).

## Scope

- In: a choosing call deciding by a marked held value (a LET name bound to one value, a drawn decider held in a
  formula), in any reader of `CALL_NAMES.answersTable`.
- Out, unchanged: an unmarked hold, a decider that is itself an array or a call that may answer one, and a choice with
  a range or array answer. The error-operand keeping rule is unchanged.

## Tests

`tests/engine/test_heldDeciderErrorNesting.ts` counts the wrapper's handler runs over a nest of `ABS` / `INT` around
choices of references decided by draws and by a LET name: one run per level (twice per level, compounding, on main).
