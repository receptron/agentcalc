# fix: an aggregate reads a calculation over a one-value held name as one value (#868)

## Finding

A LET name, and a drawn decider held ahead, stands in its formula as `LET.VALUE(n)`. `SUM`, `MAX`, `COUNT`, `AVERAGE`
and the other aggregates read an argument as a table (its logical values skipped) when `answersTable` says it may
answer one, and `LET.VALUE(n)` is a call that may. So `ISNUMBER(d)`, `d>0` or `ISBLANK(IF(d,A11,5))` with `d` bound to
one value was read as a one-cell table, and the TRUE it answers was dropped: `=LET(d,1,SUM(ISBLANK(IF(d,A11,5))))` was 0. The same text with the decider written in place is one value and counts its TRUE (1). The inline drawn form
`=SUM(ISBLANK(IF(RAND()<2,A11,A1)))`, whose decider is held the same way, had the same fault.

## Rule

The held values whose text answers no table are already marked (`oneValueHolds.ts`, #727). Where an aggregate decides
whether to read an argument as a table, each marked held value inside it is written as `0`, a one-value text, so the
argument answers a table only where its text written in place would. A held value written alone as the argument
(`SUM(x)`, `SUM((x))`) is read as before: #764 kept that reading (`LET(x,"1",SUM(x))` is 0).

## Scope

- In: the decision in `argumentValues`, which the aggregates reading through `collectArgumentValues` share (`SUM`,
  `MAX`, `MIN`, `COUNT`, `AVERAGE`, …), over a LET name or a held drawn decider marked as one value. `COUNTA` decides
  first on its own `answersTable` path and is unchanged.
- Out, unchanged: a name bound to a table or to text that may answer one, an unmarked hold (a LAMBDA's parameter,
  AGGREGATE's held values), and a name read whole.

## Tests

`tests/engine/test_heldValueAggregateArgument.ts`: the issue's rows, other calculations over a one-value name, the drawn
decider against its LET form (answer and draws), and the readings left as before. Each changed row fails on main.
