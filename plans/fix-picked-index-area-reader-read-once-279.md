# AGGREGATE's k over an INDEX with a position written as a range reads its area once (part of #279)

## Problem

`=AGGREGATE(14,4,A1:A4,INDEX((A1:A2,A3:A4),A1:A2,1,IF(RAND()<0.5,1,2)))` drew the area twice. AGGREGATE reads its k
argument for a reference first in a scope of that INDEX call (readAheadValues.ts). A position written as a range is read
as a picked reference (`pickedIndexReference`), which drew the area and kept nothing. That reference is refused, so the
call is then taken element by element, which drew the area again. The check and the calculation could pick different
areas.

## Change

What is PERMITTED, all else as before: `pickedIndexReference` keeps the area it reads under the INDEX area key when a
position is written as a range and the area is written other than a plain number (`keepsPickedArea`), as
`liftedIndexReference` already does. A kept value is only stored when the innermost scope is a reading of this call, so
nothing changes outside a reader's scope.

## Left out

- A position computed as an array (`{1;2}+0*INDEX(A1,1)`, d2): the operand rewrite changes the call's key; a later
  piece of #279.
- A position computed by another call (`1+0*INDEX(A1,1)`) and an area with a branch that calls INDEX
  (`IF(RAND()<0.5,1,INDEX(A2,1))`): the calculation does not take the kept area for them, so they draw as on main.
- Other readers already drew once for this shape.

## Verification

- `tests/engine/test_indexAreaReadOnce.ts`: AGGREGATE's k with a range in either position, a failing area: one draw
  (red with the source reverted); two occurrences draw their own; a plain-number area and a one-cell position as
  before.
- Old (main) and new compared over generated non-volatile INDEX calls with range, one-cell and array positions, areas
  written as calls, text, references, errors, plain or left out, under AGGREGATE, SINGLE, TRIMRANGE, OFFSET, CELL,
  AREAS, ROW and value readers: no grid differs.
