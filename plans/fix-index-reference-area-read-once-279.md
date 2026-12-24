# INDEX read as a reference reads a drawn area_num once when it lifts (part of #279)

## Problem

`=ISREF(INDEX((A1:A2,A3:A4),{1,2},1,IF(RAND()<0.2,1,2)))`, the issue's second example: a reference reader (`ISREF`,
`ROWS`, `AREAS`, `CELL`, `OFFSET`, AGGREGATE's k) asks `pickedIndexReference` for the call's reference. It reads
area_num for its error, then sees the positions lift and leaves the call to be taken element by element, where
`indexCallOverArray` reads area_num again: the area was drawn twice and the answer came from the second draw.

## Change

- `readAheadValues.ts` (new): values read ahead, kept in a scope under the call's name, the argument's place and every
  argument as written. A scope is opened for every function call's handler (`evaluator.ts`) and for every call the
  resolution passes rewrite (`resolveOffsetAndIndirect`, `resolveIndexRanges`, `resolvedAt` in `choiceRanges.ts`). What
  is PERMITTED, all else refused:
  - a value is kept only in a call's scope, and only where that call writes the INDEX call once among its arguments
    (case aside, text literals read as written and never as calls). Written twice (`TRIMRANGE(I,I)`), one reading
    cannot be told from the other, so nothing is kept and each draws as on main;
  - it is taken by that call's own later probe (the innermost scope), or by the evaluation the call asks for directly:
    `sheetEvaluation.ts` marks each evaluation a call asks for, and a taker two evaluations down (`SUM(I)-3`, a call
    another argument comes to write alike once resolved) is another call's and reads its own;
  - it is taken once, earliest first, and is gone when the call ends.
- `referenceCalls.ts`: where the positions lift, `pickedIndexReference` takes a value an earlier reading of the same
  call left in scope, or reads the area, and keeps it once the reading found no error. The area is still read first,
  so the error a caller answers is unchanged (skipping the reading turns `ROWS(…,3)`'s `#REF!` into 1). An area written
  as a plain number, which the element-by-element call never reads, is not kept.
- `evaluator.ts`: the lifted call's `evaluate` takes a value kept for that call and argument, the last argument written
  alike when two are, before calculating it.

## Left out

- An area that reads ahead to an error is kept by no one, since that error is then the answer for most readers; where a
  reader still takes the call element by element (AGGREGATE's k with area 0) it is drawn again, as on main.
- A range ending in the call (`A1:INDEX(…)`, which answers `#VALUE!`) reads the area once in each resolution pass and
  once more in the evaluator's reading; positions written as a bare range (`INDEX(u,A1:A2,1,area)`) are not taken as
  lifting by `pickedIndexReference` and are read as on main.
- A call the resolution pass probes before its handler (`TRIMRANGE(INDEX(u,{1;2},1,1+INT(2*RAND())))`, where the
  area is no choice) still reads the area once there and once in the handler. Deferring that probe changes when the
  resolution answers an area error.
- The other residuals listed on #279.

## Verification

- Old and new answers compared over INDEX calls in reference readers, aggregates, ranges and callbacks, with positions
  in rows, columns, both and failing, references as unions, ranges, arrays and missing sheets, and areas of every
  kind that draw nothing: no difference.
- `tests/engine/test_indexAreaReadOnce.ts`: each reader draws once and answers from that draw, a call written alike
  elsewhere reads its own, a position written like the area keeps its own; `test_readAheadValues.ts`: scopes.
