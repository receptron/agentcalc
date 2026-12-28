# fix: MATCH over an array reads a held match type as written in place (#830)

## Finding

`=LET(m,2,MATCH({25},{10;20;30},m))` answered `#N/A`; `=MATCH({25},{10;20;30},2)` answers 2. MATCH over an array of
lookup values is rewritten with its match type as read (`matchCallOverArray`, arrayMatchType.ts) before it is taken
element by element. The rewrite was refused wherever the match type place may lift (`liftsAt`), and a LET name, held
as `LET.VALUE(n)`, or an expression over a callback's parameter may lift, since it could hold an array. Each element's
call then read 2 with one lookup value, `#N/A`.

## Fix

- `matchCallOverArray` asks whether the match type may lift with each held value marked as answering one value
  written as that value in place (`liftsBeyondHeldValuesAt`, through `withOneValueHoldsWritten`), as an aggregate
  already reads such a hold (functions/statistical.ts). A LET name bound to `2` or `"2"` no longer lifts; one bound to
  `{2}` still does, as `{2}` written in place does.
- A callback's element (`MAP`, the cells of a table handed to a LAMBDA) is held marked as one value
  (functions/let-lambda.ts, `tableSource`): an element of a table is one value, as its value written in place is. A
  row or column handed whole (`BYROW`) stays a table.
- A text match type keeps its reading: `MATCH({25},{10;20;30},"2")` is `#N/A`, and so is the LET form, though the
  issue's table lists 2 for it; the issue's own column is "as written inline".

## Verification

- `tests/engine/test_matchArrayHeldMatchType.ts`: the issue's rows; lookups × match types (numbers past and within
  ±1, text, logical, error, reference) × held forms (LET name, bracketed, renamed, LAMBDA argument), each against the
  match type written in place; a callback element's calculation; a BYROW row and a held `{2}` stay tables; a held draw
  drawn once. Red on main.
- A differential run of main against this branch (MATCH and XMATCH × lookups × match types incl. arrays and draws ×
  inline, LET, LAMBDA, MAP and BYROW forms): every changed LET or MAP answer equals the match type written in place.
