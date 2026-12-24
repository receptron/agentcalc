# INDEX read as a reference reads a drawn area_num once when it lifts (part of #279)

## Problem

`=ISREF(INDEX((A1:A2,A3:A4),{1,2},1,IF(RAND()<0.2,1,2)))`, the issue's second example: a reference reader (`ISREF`,
`ROWS`, `AREAS`, `CELL`, AGGREGATE's k, a range ending in the call) asks `pickedIndexReference` for the call's
reference. It reads area_num for its error, then sees the positions lift and leaves the call to be taken element by
element, where `indexCallOverArray` reads area_num again: the area was drawn twice and the answer came from the second
draw.

## Change

- `readAheadValues.ts` (new): values a reading ahead calculated, kept for the cell being calculated (the cell object is
  fresh each calculation, as `randomCalls.ts` relies on) under the call's name, the argument's place and every argument
  as written, each taken once, earliest first.
- `referenceCalls.ts`: where the positions lift, `pickedIndexReference` keeps the area's value once it has read it and
  found no error. The area is still read first, so the error a caller answers is unchanged (skipping the reading turns
  `ROWS(…,3)`'s `#REF!` into 1).
- `evaluator.ts`: the lifted call's `evaluate` takes a value kept for that call and argument before calculating it.

## Left out

- An area that reads ahead to an error is kept by no one, since that error is then the answer for most readers; where a
  reader still takes the call element by element (AGGREGATE's k with area 0) it is drawn again, as on main.
- The other residuals listed on #279.

## Verification

- Old and new answers compared over INDEX calls in reference readers, aggregates, ranges and callbacks, with positions
  in rows, columns, both and failing, references as unions, ranges, arrays and missing sheets, and areas of every
  kind that draw nothing: no difference.
- `tests/engine/test_indexAreaReadOnce.ts`: each reader draws once and answers from that draw; `test_readAheadValues.ts`.
