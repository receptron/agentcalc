# fix: an OFFSET whose reference a choice computes reads as its reference at a range end (#638)

## Finding

`resolveReferenceCalls` (referenceCalls.ts) reads a formula's reference calls ahead beside a choosing call only where no
call computes an OFFSET's reference (`computesAnOffsetBase`, #346): read ahead, a base answering an error or a value
would lose OFFSET's own error. So `=SUM(OFFSET(IF(TRUE,A3),0,0):A4)` kept the OFFSET as a call beside `:`, which the
range read as `#VALUE!`, though `=OFFSET(IF(TRUE,A3),0,0)` alone answers A3.

## Fix

- `pieceByPieceCalls.ts`: `computedOffsetBases` lists the span of each OFFSET's first argument that a call computes, by
  the same scan `computesAnOffsetBase` uses.
- `offsetBaseReadAhead.ts` (pure): `mayCalculateOffsetBaseAhead` states which computed bases may be calculated once more
  ahead: only choosing, logical and reference calls (IF, IFS, CHOOSE by a written number, SWITCH, IFERROR, IFNA, AND,
  OR, NOT, LET, INDEX, OFFSET) over cells, logicals, numbers and names that are no function's, with no sheet, text,
  array or arithmetic. So the extra calculation draws, charts, reads the clock and calls back nothing, and a missing
  sheet keeps its #REF!.
- `referenceCalls.ts`: `readsAheadBesideChoice` now permits such a formula where every computed base stands outside an
  argument read only when needed (`heldBackPositions`: an untaken branch is never calculated), is permitted by
  `mayCalculateOffsetBaseAhead`, and answers one reference through the resolver's `referenceOf` (the reader the OFFSET
  resolution itself uses). Otherwise the formula is left as before.

## Checked

- Generated OFFSET range ends over bases (IF, CHOOSE, SWITCH, LET, IFERROR, nested OFFSET, INDEX, INDIRECT, a union's
  INDEX, a cell condition; values, errors, text and a draw), four offset shapes and ten places, old against new: every
  changed answer equals the formula with the base's reference written out; no row with an error, value or drawn base
  changed.
- One pin moved to the reference's answer: `=ROWS(A1:OFFSET(IF(TRUE,A1),1,0))`, as `=ROWS(A1:A2)`. An INDIRECT base
  (`=SUM(A1:OFFSET(INDIRECT("A1"),IF(TRUE,1),0))`) is not permitted and stays as on main.
- Review round 1: an untaken branch, a missing sheet and samplers handed by name kept main's answers and call counts;
  the generated check now compares the whole span list against an independent reading.
