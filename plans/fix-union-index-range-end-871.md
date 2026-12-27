# fix: a range ending at an INDEX over a union or a bracketed reference (#871)

## Finding

`resolveIndexRanges` (referenceCalls.ts) reads a range end that is an INDEX in cell mode unless its base is a reference
written alone. Over a union or a bracketed reference a pick of more than one cell (row 0, or a whole area) was refused,
so `=SUM(A1:INDEX((A1:A2,A3:A4),0,1,2))` answered `#VALUE!`, and where the position or area drew, the end was read
again by the reader rewrite (`soleIndexEnd` refused anything but a reference written alone), drawing once per reading.

## Design (settled with Codex)

- `picksAreaAtRangeEnd` (permitted form): an end over a reference written alone is read ahead as the area it picks, as
  before; so is one over a bracketed reference or union naming no sheet, with no array position, whose picks draw
  nothing, or draw once where nothing else in the formula draws, so the read takes no draw out of turn. Every other end
  is read as on main.
- `soleIndexEnd` admits a union or bracketed base whose positions draw once through a choice (`IF`, `CHOOSE`, …): in a
  formula drawing beside a choice nothing is read ahead (referenceCalls.ts), so the reader reads the end in its turn.
  One drawing otherwise is left as on main, since the pass ahead may already have drawn it.

## Verification

- `tests/engine/test_unionIndexRangeEnd.ts`: the issue's rows; constant ends read as the area picked; a generated set of
  readers × union and bracketed bases × positions × draw orders, each one draw and the answer of the formula with the
  drawn value written. Red on main; reverting either source change turns it red.
- Changed pins: `test_indexRangeEnds.ts` moves the drawing union and the drawing bracketed base to the accepted chains;
  `test_indexRangeEndDrawnChoice.ts` drops the `(A1:A4),INT(RAND())` row pinned at `#VALUE!` in three draws, which now
  answers 10 in one.
  `test_drawnIndexAreaOnce.ts` (#803): the union row-0 pin moves from `#VALUE!` to 10, and `IF(1,2,RAND())` as the area,
  pinned at `#VALUE!` as on main, moves to the new suite at 6 with no draw.
