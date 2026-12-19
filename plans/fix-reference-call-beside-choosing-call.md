# Fix: a range ending in OFFSET, INDIRECT or INDEX loses its reference when the formula holds a choosing call (#346)

## Problem

`resolveReferenceCalls` (referenceCalls.ts) replaces each OFFSET, INDIRECT, TRIMRANGE and ANCHORARRAY call, and each
INDEX call ending a range, by the reference it names before the formula is read. It skips the whole formula when the
formula names IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET or LAMBDA anywhere, so that a call inside a branch not taken
is never read. A reference call that only holds such a call in its own arguments is skipped too, though its
arguments are evaluated whenever it is. A function that reads the range then gets `A1:OFFSET(…)` as text:
`=SUM(A1:OFFSET(A1,IF(TRUE,1),0))` is `#VALUE!` and `=ROWS(A1:OFFSET(A1,IF(TRUE,11),0))` is 1 where their
spellings without IF are 12.

## Change

- `src/engine/pieceByPieceCalls.ts` (pure): `enclosingCalls`, moved from choiceRanges.ts, and
  `insidePieceByPieceCall(blanked, at)`, whether a call read piece by piece encloses position `at`.
- `resolveReferenceCalls` decides per call: a reference call, or an INDEX ending a range, is left as written only when
  `insidePieceByPieceCall` holds for it. Nothing else changes in how a call is resolved.
- An OFFSET whose reference argument calls one of them (`OFFSET(IF(c,A1),1,0)`) is replaced ahead only by a
  reference; anything else it would be (an error the choice answers, the `#VALUE!` of a value) is left to OFFSET's own
  evaluation, as before, since read ahead a choice naming no reference is `#VALUE!` where OFFSET answers its error.
- `resolveChoiceRanges` uses the same rule in place of its own list.

## Scope

- Every formula holding a choosing call or LET/LAMBDA and a reference call outside it. A reference call inside one
  keeps main's reading, resolved when its piece is evaluated.
- Not changed: how a call is resolved once it is (resolvedCall, indexReference), and the evaluator's
  `calledReference`.

## Verification

- Unit tests on `insidePieceByPieceCall`, both directions.
- Engine tests on the formulas in #346 and their siblings (other sheets, bracketed ends, INDEX/INDIRECT, COLUMNS/SUM/AREAS).
- A differential: main's `resolveReferenceCalls` beside the new one over generated formulas, every changed answer
  checked against the formula's spelling without the choosing call.
