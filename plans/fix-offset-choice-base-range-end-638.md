# fix: an OFFSET whose reference a choice computes reads as its reference at a range end (#638)

## Finding

`resolveReferenceCalls` (referenceCalls.ts) reads a formula's reference calls ahead beside a choosing call only where no
call computes an OFFSET's reference (`computesAnOffsetBase`, #346): read ahead, a base answering an error or a value
would lose OFFSET's own error. So `=SUM(OFFSET(IF(TRUE,A3),0,0):A4)` kept the OFFSET as a call beside `:`, which the
range read as `#VALUE!`, though `=OFFSET(IF(TRUE,A3),0,0)` alone answers A3.

## Fix

- `pieceByPieceCalls.ts`: `computedOffsetBases` lists the span of each OFFSET's first argument that a call computes, by
  the same scan `computesAnOffsetBase` uses.
- `referenceCalls.ts`: `readsAheadBesideChoice` now permits such a formula where every computed base answers one
  reference through the resolver's `referenceOf` (the reader the OFFSET resolution itself uses). Without a reader, or
  where a base answers an error or a value, the formula is left as before.

## Checked

- Generated OFFSET range ends over bases (IF, CHOOSE, SWITCH, LET, IFERROR, nested OFFSET, INDEX, INDIRECT, a union's
  INDEX, a cell condition; values, errors, text and a draw), four offset shapes and ten places, old against new: every
  changed answer equals the formula with the base's reference written out; no row with an error, value or drawn base
  changed.
- Two pins moved to the reference's answer: `=ROWS(A1:OFFSET(IF(TRUE,A1),1,0))` (2) and
  `=SUM(A1:OFFSET(INDIRECT("A1"),IF(TRUE,1),0))` (12).
