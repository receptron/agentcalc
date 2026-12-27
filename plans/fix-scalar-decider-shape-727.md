# Fix: a choice decided by a LET name is lifted as the name's text written in its place would be (#727, #732)

## Symptom

`=LET(t,0.3>0.5,ROWS(IF(t,A1:A3,SEQUENCE(2))))` answers 3; `0.3>0.5` written in the name's place answers 2. A name
bound to any computed value is held as `LET.VALUE(n)`, a call that may answer a table, so `liftedOperands` lifts the
choice over every argument. The lift then pairs up the branches (3 rows and 2), and reads the branch the choice does not
take (`IF(t,RANDARRAY(3),RANDARRAY(2))` draws both). A choice decided by a draw is held the same way
(`heldDecisions.ts`), so `=ROWS(IF(RAND()>0.5,A1:A3,SEQUENCE(2)))` answered 3 too. The same lift read a volatile answer
once for each cell of a range answer beside it, and answered the range's shape (#732:
`=LET(t,RANDBETWEEN(1,1),ROWS(SWITCH(t,1,RAND(),A1:A12)))`).

## Rule

A value held from text is marked as answering one value (`oneValueHolds.ts`) when the value is not a table and every
array operand of its text (`arrayOperands(text, CALL_NAMES)`) is itself a held value so marked: that is when the text
written in place would not lift a choice. `liftedOperands` lifts a choosing function only when a deciding argument holds
an array operand that is not such a marked value. The text is known where LET binds a name (after its drawn decisions are
held, each decider with its text) and where a drawn decider is held in a formula (`heldDecisions.ts`). A name bound to another name reads through
it.

The mark is read only there. `CALL_NAMES.answersTable` is unchanged, since it also decides how functions such as `SUM`
and `AGGREGATE` read an argument (a LET name bound to text stays a held argument).

A value held without its text (`AGGREGATE`'s held values, the values a LAMBDA is handed) is not marked, as before.

## Scope

- In: a choice decided by a LET name, or by a held drawn decider or draw, bound to text that answers no table.
- Out, unchanged: a binding whose text may answer a table (`INDEX`, `TAKE`, `REDUCE`, `{0}`, `SEQUENCE(1)`) reads as
  that text written in place, which still lifts; a choice decided by a `LET` call written in place
  (`IF(LET(t,1>2,t),…)`); a binding in which a marked value stands inside another call (`NOT(s)`,
  `IF(RAND()>0.5,A1,A2)+0`), since that call is an array operand whatever its decider is.

## Tests

`tests/engine/test_heldDeciderShape.ts`:

- generated (bindings × choices × readers): a name bound to one value answers and draws as the value written in its
  place, and a name bound to any binding, directly or through another name, as the binding's text written in place;
- pinned shapes; a drawn decider equal to LET; #732's readers (ROWS, TRIMRANGE, SUMIF, SORT, ISREF, `+0`, INDEX,
  TOCOL, TAKE, MATCH) equal to the literal decision plus the name's own draw; a deciding `LET` call and one-cell arrays,
  still lifted.
