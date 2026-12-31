# fix: a LAMBDA helper's array argument refused for its size answers the refusal, not one error element (#645)

## Problem

The table readers listed in #645 now answer as their direct forms (the issue's first comment). What is left is the
LAMBDA helpers. `MAP`, `BYROW`, `BYCOL`, `REDUCE` and `SCAN` read an array argument that is not a sole range as its
value. When that value is refused for its size, the read answers the layout cap's `#NUM!` as one value. The helper
then hands that `#NUM!` to its LAMBDA as a one-element table, so `LAMBDA(x,7)` answers `7` and `ERROR.TYPE(x)` answers
6:

- `=BYROW(OFFSET(S!A1,0*RAND(),0,262144,16384),LAMBDA(x,7))`
- `=BYCOL(INDEX(S!A1:XFD262144,0*RAND(),0),LAMBDA(x,7))`
- `=MAP(OFFSET(S!A1,0*RAND(),0,262144,16384),LAMBDA(x,7))`
- `INDIRECT(IF(RAND()>=0,"S!A1:XFD262144","S!A1"))` as the source

Without the draw, the evaluator hands the helper the reference itself, and the helper answers the refusal (#937, #736).
With a draw in the argument, the evaluator hands it as written, so that it is drawn only once. The same happens for an
argument that calculates over such a reference (`S!A1:XFD262144+1`, `ABS(S!A1:XFD262144)`), with or without a draw.

## Rule

Once the cap's `#NUM!` is a value, it looks the same as a `#NUM!` the argument calculates, and `MAP(SQRT(-1),LAMBDA(x,7))`
must still answer `7`. So the refusal is noted where it is made:

- `layoutRefusalsMet.ts` counts each refusal the engine's layout makes for a value's size: a range read past the cap
  (`rangeReading.ts`, `refuseAfterStoredCells`) and a table built past it (`hugeTableAnswer.ts`, `tableRefusal`).
- A helper's array argument read as a value is the refusal when its read met one and its value is one `#NUM!`.
- Each refusal is counted at the depth of cell formulas under evaluation (`drawingOffsetBase.ts`). A cell's formula that
  another formula calculates on first read is one level deeper, so its refusals stay its own: a drawn one-cell `OFFSET`
  onto a cell whose own formula was refused still hands that cell's `#NUM!` to the LAMBDA. Nothing is added to a cell's
  calculation, so a chain of cells holds as many cells as before.
- The helper still calls its LAMBDA exactly as before. Then it answers the cap's `#NUM!` in place of what the LAMBDA
  answered. The helper's own draws and reads stay as they were on main, and a loop through the cell is still found.
  What reads the helper's answer may then take another path, such as an `IFERROR` fallback.

## Left out

- `MAP` and `SCAN` over a computed argument answer `#NUM!`, where the direct form answers `#SPILL!` because there is no
  room to spill. The computed argument's shape is unknown once its value is refused, so the spill-room check cannot be
  asked. Both answers are refusals.
- A function that answers `#NUM!` for the size of its own answer (`CORRMATRIX`, `COVMATRIX`, `DISTANCE.MATRIX`, the
  table profiles, clustering) answers an error value, as `OLS` over such a reference does. That value is handed to the
  LAMBDA as before.
- A refusal the argument meets and then turns into a `#NUM!` of its own still counts as the argument's refusal:
  `MAP(IFERROR(ROUND(1,S!A1:XFD262144),SQRT(-1)),LAMBDA(x,7))` answers `#NUM!`, not 7. A fallback that is not one `#NUM!`
  is handed on as before.
- The direct form calls the LAMBDA once at the source's first line, and `REDUCE`/`SCAN` call nothing. The computed form
  keeps main's single call on the one error element, so its draw count does not change.

## Verification

- `tests/engine/test_layoutRefusal.ts`: the issue's formulas and the siblings above answer `#NUM!`. An ordinary
  `#NUM!` argument, an argument that catches the refusal, a referenced cell whose own formula was refused, and small
  drawn references all keep their answers. Draw counts match main.
- A throwaway differential of main and this branch over generated helper formulas, comparing the whole workbook and
  the draw count. The only differences are formula cells turning into `#NUM!` where the argument's value was refused.
