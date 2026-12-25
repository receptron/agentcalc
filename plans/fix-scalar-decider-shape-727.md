# Fix: a choice decided by a LET name answering one value answers the chosen argument whole (#727, #732)

## Symptom

`=LET(t,0.3>0.5,ROWS(IF(t,A1:A3,SEQUENCE(2))))` answers 3; the literal `FALSE` in the name's place answers 2. A name
bound to any computed value is held as `LET.VALUE(n)`, a call that may answer a table, so `liftedOperands` lifts the
choice over every argument. The lift then pairs up the branches (3 rows and 2), and reads the branch the choice does not
take (`IF(t,RANDARRAY(3),RANDARRAY(2))` draws both). A choice decided by a draw is held the same way
(`heldDecisions.ts`), so `=ROWS(IF(RAND()>0.5,A1:A3,SEQUENCE(2)))` answered 3 too. The same lift read a volatile answer once for each
cell of a range answer beside it, and answered the range's shape (#732:
`=LET(t,RANDBETWEEN(1,1),ROWS(SWITCH(t,1,RAND(),A1:A12)))`).

## Rule

- `liftedOperands` marks the operands written in a choosing function's deciding arguments (`decides`).
- `evaluateCallOverArrays` reads the operands in written order. Once every deciding operand is read and each is a call
  to `LET` or `LET.VALUE` (`passesShape`: they answer the shape they were handed) that answered one value, read for its
  shape, it stops. It hands what it read to the call's own reading and does not lift: the choice answers its chosen
  argument whole, and an argument after the deciders is not read here.
- The marks are kept only where every deciding operand reads alike when the call reads it again (`readsAlikeAgain`),
  so a decider that draws is not drawn anew by the fall-back.
- Any other call in a deciding argument reads as before. A function that may answer a reference (`TAKE`, `INDEX`,
  `XLOOKUP`) is read as its value, one cell as one value, so its shape is not known here (`oneCellTables.ts`).

## Scope

- In: `IF`, `IFS`, `CHOOSE`, `SWITCH`, `IFERROR`, `IFNA` decided by a LET name or a LET; held drawn decisions.
- Out: a deciding `INDEX`, `XLOOKUP` or other call answering one value (still lifted); a deciding `LET` that draws
  (`IF(LET(u,RAND(),u>0.5),…)`, still lifted, since the choice's own reading would draw it again); a name bound to `TAKE` of a
  constant, which the engine holds as one value (`TYPE` answers 1) where Excel holds a one-cell array.

## Tests

`tests/engine/test_heldDeciderShape.ts`: a generated property (bindings × choices × readers) that a LET name bound to
one value answers and draws as the value written in its place; pinned shapes; a drawn decider equal to LET; one-cell
arrays still lifted; #732's readers (ROWS, TRIMRANGE, SUMIF, SORT, ISREF, `+0`, INDEX, TOCOL, TAKE, MATCH) equal to the
literal decision plus the name's own draw; a deciding LET that draws, as before.
