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
passes) and answering alike each time as a whole (no draw, no clock, no workbook function: the engine evaluates
rewritten text again, so a draw read ahead could change which draw each call takes), handing no draw or clock
function, or workbook function, to a helper by name as a whole argument (`REDUCE(1,{9},RANDBETWEEN)`, read by spelling, so a LET or LAMBDA name spelled as one counts too; defined names are
written out before the resolver sees the text), and with no call computing any
OFFSET's reference (read ahead, or once a nested rewrite has taken the formula's choosing call, such a base names no
reference where OFFSET's own evaluation answers the error it gives), a reference call is resolved ahead only when no
argument read only when needed holds it. A
formula naming none of them is resolved as before.

- `src/engine/pieceByPieceCalls.ts` (pure): `enclosingCalls` (moved from choiceRanges.ts), `insidePieceByPieceCall`,
  `namesPieceByPieceCall`, and `heldBackPositions`, one linear pass marking each position an argument read only when
  needed holds: any argument of IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET, LAMBDA, ISOMITTED or a deferred LAMBDA
  call, FILTER's if_empty and XLOOKUP's if_not_found; an array constant's commas count as its own.
- `resolveReferenceCalls` (referenceCalls.ts) decides once whether the formula names such a call and hands that to both
  passes, and leaves the formula as written unless it answers alike and `computesAnOffsetBase` (pieceByPieceCalls.ts,
  one pass) finds no computed OFFSET reference; each pass skips a call `heldBackPositions` marks. `closingBrackets`
  finds every bracket's close in one pass, scanned again only after a replacement; `calledNames` (answersAlike.ts)
  reads each name run once, so `evaluatesAlike` stays linear on a long name.
- `resolveChoiceRanges` uses `insidePieceByPieceCall`, main's rule, unchanged.

## Scope

- Changed: formulas naming one of those calls and answering alike, for reference calls outside all of them.
- Each condition is checked on the text one resolver invocation receives: a branch the engine evaluates on its own
  (`IF(TRUE,SUM(A1:OFFSET(A1,IF(TRUE,1),0)),OFFSET(INDEX(1/0,1),0,0))`) is decided on its own text.
- Not changed: formulas naming none, including a lazy argument there (#349); formulas naming a draw, the clock or a
  workbook function (a direct call through a local function, `LET(f,LAMBDA(x,x),f(1))`, included), or handing one to a
  helper by name, or naming a LET or LAMBDA name spelled as one, written alone as an argument; formulas where a call computes some OFFSET's reference
  (main's answer for that text as written, not its plain spelling); calls inside a choosing call; INDEX whose reference is a choice or whose
  positions are written with LET.

## Verification

- Unit tests on `insidePieceByPieceCall`, both directions.
- Engine tests on the formulas in #346 and their siblings (other sheets, bracketed ends, INDEX/INDIRECT, COLUMNS/SUM/AREAS).
- A differential: main's `resolveReferenceCalls` beside the new one over generated formulas, every changed answer
  checked against the formula's spelling without the choosing call.
