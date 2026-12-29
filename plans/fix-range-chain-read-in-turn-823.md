# fix: a range ending at a drawn reference call is read in its turn, as the reference it names (#823)

## Finding

After #857 and #885, a range chain ending at an INDEX, OFFSET or INDIRECT whose position, area or text is drawn still
answered `#VALUE!`, a wrong count, or a draw out of its written order wherever #857's whole-cell rewrite did not reach:
a reader inside an operator or a lifted call, beside a reference call or a choice, after an earlier draw, a chain naming
a sheet, two drawing ends, OFFSET and INDIRECT ends, positions beyond #857's permitted form, COUNTIF/SUMIF and the table,
text, matrix and cash-flow readers. Two causes:

1. A reader reached the chain as text it did not take for a reference (`answersTable` excludes a chain decided by a
   call), evaluated it, and got a table where it reads one value (`scalarOf` → `#VALUE!`), or read nothing at all
   (COUNTIF's criteria range).
2. `resolveIndexRanges` and `resolveOffsetAndIndirect` (referenceCalls.ts) read a drawing call ahead, right to left,
   so a later drawing end took its draw before an earlier `RAND()`; a union's INDEX read ahead in cell mode drew, found
   no single cell and was drawn again.

## Change (the owner's direction: one shared lazy resolver; a lift draws once per element)

- `rangeChainCallEnds.ts` (pure): whether an argument is one range chain ending at a reference call, each operand a
  written reference or a call that always names a reference or fails (INDEX naming one, `picksWrittenReference`, no
  position itself a chain; OFFSET of a written reference or INDIRECT, none of whose arguments answers a table), its
  ends in written order, a call spelled with a space before its bracket read as the call. `draws` counts a drawing
  function handed on by name.
- `rangeChainReadAhead.ts` (pure, `readsInTurn`): which reference calls the read-ahead passes leave for their reader. A
  formula is read in turn only when a drawing chain is written as a whole argument and every drawing reference call in
  it ends such a chain or sits in one written as a whole argument itself, each outside the arguments read only when
  needed (`heldBackPositions`) and the places its call lifts over (`liftedOnce`). Any other formula keeps the
  read-ahead: a call read ahead beside one left would draw first.
- `rangeChainReference.ts`: the shared resolver. Each call end is read once, left to right (INDEX in area mode, its
  drawing positions decided in written order when its area draws; OFFSET and INDIRECT through `resolvedCall`); the
  first failure is the whole's; the ends are joined on their sheets (`joinedEnds`, now exported) and bounded as the
  evaluator bounds chains; a chain naming a missing sheet is #REF! with nothing drawn.
- It is reached at two boundaries, for a call with a drawing chain among its written arguments (`rangeChainReader`):
  the call boundary (`withRangeChainsRead` in evaluator.ts, every chain argument up to the first other argument that
  may draw, never one read only when needed) and the reader boundary (`FunctionContext.readRangeChain`, read by
  `chosenOf`).
- The range operator path (`calledReference`) reads a written drawing end through the same resolver; a choice's pick
  reads as before.

## Left out

- A drawing reference call read ahead in a formula with no drawing range chain read in turn
  (`=SUM(RAND(),A1:A4,OFFSET(A1,INT(2*RAND()),0))`, the issue's last comment), and any formula the read-ahead scope
  refuses (a chain in a union, under an operator, lifted over, or beside a drawing call in a fallback): they read as on
  main.
- A reader that classifies its argument itself, reached after an earlier drawing argument (`=CONCAT(RAND(),R)`).
- A chain inside an argument read only when needed is read ahead as on main, so
  `=IFERROR(SUM(Missing!A1:INDEX(Missing!A1:A4,IF(…))),RAND())` still draws for the missing sheet.
- A non-drawing chain beside a choice (`=SUM(A1:INDEX(A1:A4,2),IF(TRUE,0,0))`) still answers `#VALUE!`.
- An INDEX picking from a range chain (`INDEX((A1:INDEX(…)),0)`) and a chain ending at a choosing call (`A1:IF(…)`).

## Verification

- `tests/engine/test_rangeChainReadInTurn.ts`: readers × chain shapes × draw scripts against the same formula with each
  drawn decision written as its value (answer and draw count); the issue's families; draw order beside other draws;
  unread branches; missing sheets; the pure predicate both ways.
- Pins in `test_indexRangeEndDrawnChoice.ts` and `test_unionIndexRangeEnd.ts` that held main's wrong answers move to the
  decided answer.
