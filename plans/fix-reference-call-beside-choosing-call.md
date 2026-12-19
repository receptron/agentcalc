# Fix: a range ending in OFFSET, INDIRECT or INDEX loses its reference when the formula holds a choosing call (#346)

## Problem

`resolveReferenceCalls` (referenceCalls.ts) replaces each OFFSET, INDIRECT, TRIMRANGE and ANCHORARRAY call, and each
INDEX call ending a range, by the reference it names before the formula is read. It skips the whole formula when the
formula names IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET or LAMBDA anywhere, so that a call inside a branch not taken
is never read. A reference call that only holds such a call in its own arguments is skipped too, though such a call
is read when evaluated as a whole. A function that reads the range then gets `A1:OFFSET(…)` as text:
`=SUM(A1:OFFSET(A1,IF(TRUE,1),0))` is `#VALUE!` and `=ROWS(A1:OFFSET(A1,IF(TRUE,11),0))` is 1 where their
spellings without IF are 12.

## Change

The rule, stated as what is newly permitted: in a formula naming one of those calls (as first received, through both
passes), a reference call is resolved ahead only when no argument read only when needed holds it, it answers alike
each time (no draw, no clock, no workbook function), and, for OFFSET, its own reference holds none of those calls. A
formula naming none of them is resolved as before.

- `src/engine/pieceByPieceCalls.ts` (pure): `enclosingCalls` (moved from choiceRanges.ts), `insidePieceByPieceCall`,
  `namesPieceByPieceCall`, and `heldBackPositions`, one linear pass marking each position an argument read only when
  needed holds: any argument of IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET, LAMBDA, ISOMITTED or a deferred LAMBDA
  call, FILTER's if_empty and XLOOKUP's if_not_found; an array constant's commas count as its own.
- `resolveReferenceCalls` (referenceCalls.ts) decides once whether the formula names such a call and hands that to both
  passes; each pass skips a call `heldBackPositions` marks, one that does not answer alike, and an OFFSET moving from a
  choice (read ahead such a base names no reference where OFFSET's own evaluation answers the choice's error).
- `resolveChoiceRanges` uses `insidePieceByPieceCall`, main's rule, unchanged.

## Scope

- Changed: formulas naming one of those calls, for reference calls outside all of them that answer alike.
- Not changed: formulas naming none, including a lazy argument there (#349); calls inside one; calls holding a draw;
  OFFSET moving from a choice; INDEX whose reference is a choice or whose positions are written with LET.

## Verification

- Unit tests on `insidePieceByPieceCall`, both directions.
- Engine tests on the formulas in #346 and their siblings (other sheets, bracketed ends, INDEX/INDIRECT, COLUMNS/SUM/AREAS).
- A differential: main's `resolveReferenceCalls` beside the new one over generated formulas, every changed answer
  checked against the formula's spelling without the choosing call.
