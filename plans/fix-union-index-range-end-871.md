# fix: a range ending at an INDEX over a union or a bracketed reference (#871)

## Finding

`resolveIndexRanges` (referenceCalls.ts) reads a range end that is an INDEX in cell mode unless its base is a reference
written alone. Over a union or a bracketed reference a pick of more than one cell (row 0, or a whole area) was refused,
so `=SUM(A1:INDEX((A1:A2,A3:A4),0,1,2))` answered `#VALUE!`, and where the position or area drew, the end was read
again by the reader rewrite (`soleIndexEnd` refused anything but a reference written alone), drawing once per reading.

## Design (settled with Codex)

- `rangeEndReading`: an end over a reference written alone, or over a bracketed reference or union, is read ahead as
  the area it picks. A drawing bracketed or union end is read ahead only when nothing else in the formula draws and one
  of its picks draws; otherwise it is left for its turn rather than read ahead as a cell (which drew out of order).
  Positions written as arrays are lifted elsewhere and read as one cell, as before.
- `soleIndexEnd` admits a union or bracketed base whose positions draw once (`positionsDrawOnce`); one answering alike
  is already read ahead by `resolveIndexRanges`.

## Verification

- `tests/engine/test_unionIndexRangeEnd.ts`: the issue's rows; constant ends read as the area picked; a generated set of
  readers × union and bracketed bases × positions × draw orders, each one draw and the answer of the formula with the
  drawn value written. Red on main; reverting either source change turns it red.
- Changed pins: `test_indexRangeEnds.ts` moves the drawing union and the drawing bracketed base to the accepted chains;
  `test_indexRangeEndDrawnChoice.ts` drops the `(A1:A4),INT(RAND())` row pinned at `#VALUE!` in three draws, which now
  answers 10 in one.
  `test_drawnIndexAreaOnce.ts` (#803): the union row-0 pin moves from `#VALUE!` to 10, and `IF(1,2,RAND())` as the area,
  pinned at `#VALUE!` as on main, moves to the new suite at 6 with no draw.
