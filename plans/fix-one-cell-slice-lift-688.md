# One-cell slice of an array constant is an array (#688)

## Problem

`=SUM(IFNA(TAKE({1;2},1),{1,2}))` answered 1 where `{1}` written in place answers 2. A choice is decided element by
element when a deciding argument answers a table, read with the shape kept (`keepsOneCellTable`). A one-cell answer
keeps its shape only for the functions that always answer an array (oneCellTables.ts). TAKE, DROP, CHOOSEROWS and
CHOOSECOLS are left out because they may answer a reference, so their one-cell answer was read as one value and the
choice was decided by it, losing the lift over its other arguments. `TYPE(TAKE({1;2},1))` answered 1 for the same reason.

## Rule

What is PERMITTED, all else as before: a one-cell answer of TAKE, DROP, CHOOSEROWS or CHOOSECOLS whose first argument
is an array constant as written (`isWrittenArrayConstant`: every element a constant, rows of one length; brackets
around it allowed, and a leading `+` is dropped before, as everywhere `+x` is `x`) is kept as a table where the shape is asked for
(`keepsOneCellAnswer(name, args)`). A one-cell error stays the error, as for every function (`isOneCellTable`), so
`TYPE(TAKE({#N/A;2},1))` is 16 where `TYPE({#N/A})` is 64.
A slice of a constant can never be a reference, so it is an array, as Excel holds it.

The same holds for a first argument that is a name holding an array (`holdsTable`, let-lambda.ts: the `LET.VALUE(n)`
a LET name, a LAMBDA parameter, or a GROUPBY / PIVOTBY / BYROW group is written as, its value a table). An inline
LAMBDA call writes its constant argument into the body, so without this a LAMBDA parameter counted as written while a
LET name and a GROUPBY group did not; test_groupCell.ts's generated check found that. Settled with Codex (option (a)).
A name holding one value, or a reference, is read as before.

## Left out

- A slice of a range (`TAKE(A1:A2,1)`): it answers a reference, which the engine reads as `A1` is read
  (`=SUM(IFNA(A1,{1,2}))` is 1). The issue expected 2 there. Settled with Codex: TAKE of a reference is a reference
  in Excel (tests/engine/fixtures/take-drop-reference-excel.json), and a catcher whose first argument is a one-cell
  reference is decided once on its value, so 1 stays, pinned by a test. `A1:A1` lifting where `A1` does not is #772.
- A slice of a calculation written in place (`TAKE(SEQUENCE(2),1)`): its source reaches the function already
  calculated, so the text does not show it is an array; left as on main. Bound to a name first
  (`LET(v,SEQUENCE(2),TAKE(v,1))`) it is held as a table, so it is an array.

## Verification

- `tests/engine/test_oneCellSliceLift.ts`: each slice of a constant under the issue's shapes answers as the constant
  written in place, and the issue's table values; a slice of a range as before.
- `tests/engine/test_oneCellArrayType.ts`: `keepsOneCellAnswer` in both directions; TYPE is 64 for a slice of a constant
  and of a name holding an array, the value's type for a name holding a value or an error.
- `tests/engine/test_oneCellSliceLift.ts`: a held array lifts under a catcher; GROUPBY and PIVOTBY write `#VALUE!` for
  `LAMBDA(v,TAKE(v,1))`. `test_groupCell.ts` passes on the seed that failed and a sweep of others.
- Both red with the source reverted.
- Old (main) and new compared over generated slices, wrappers, choosers and readers: every changed answer is the
  answer main gives with the slice replaced by the array constant it answers; nothing else changes. A second comparison
  over names holding values (LET, LAMBDA, MAP, BYROW, BYCOL, REDUCE, SCAN, MAKEARRAY, GROUPBY) changes only slices of a
  name holding an array, each to the answer of the array written in place.
