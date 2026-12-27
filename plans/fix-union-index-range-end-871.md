# fix: a range ending at an INDEX over a union or a bracketed reference (#871)

## Finding

`resolveIndexRanges` (referenceCalls.ts) reads a range end that is an INDEX in cell mode unless its base is a reference
written alone. Over a union or a bracketed reference a pick of more than one cell (row 0, or a whole area) was refused,
so `=SUM(A1:INDEX((A1:A2,A3:A4),0,1,2))` answered `#VALUE!`, and where the position or area drew, the end was read
again by the reader rewrite (`soleIndexEnd` refused anything but a reference written alone), drawing once per reading.

## Design (settled with Codex)

- `picksAreaAtRangeEnd`: a base written alone is read in area mode; so is a bracketed or union base where nothing
  before the end draws and at most one of its positions or area draws, so reading it ahead takes no draw out of turn.
  Excel follows a range end to the rectangle it picks.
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
