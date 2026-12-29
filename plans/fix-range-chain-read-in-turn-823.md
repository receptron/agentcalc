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
  written reference or a call that always names a reference or fails (INDEX naming one, `picksWrittenReference`;
  OFFSET of a written reference or INDIRECT, none of whose arguments answers a table), and its ends in written order.
  `drawnEndName`: such a call that draws. `readsInTurn`: which reference calls of a formula the read-ahead passes leave
  for their reader: every call end of a chain with a drawing end (nested chains included), and beside such a chain every
  other drawing reference call, outside the arguments read only when needed (`heldBackPositions`).
- `rangeChainReference.ts`: the shared resolver. `rangeChainReference` reads each call end once, left to right (INDEX in
  area mode, OFFSET and INDIRECT through `resolvedCall`), the first failure the whole's, and joins the ends on their
  sheets (`joinedEnds`, now exported from heldReferenceResolution.ts), bounded as the evaluator bounds chains; a chain
  naming a missing sheet is #REF! without reading it.
- It is reached at the two boundaries where an argument is read, for a call with a drawing chain among its arguments
  (`rangeChainReader`); any other call reads its chains as before:
  - the call boundary (evaluator.ts, `withRangeChainsRead` after `callArgumentsAsReferences`): every chain argument up
    to the first other argument that may draw, never one read only when needed (`readsArgumentWhenNeeded`), none where
    an argument names a missing sheet;
  - the reader boundary (`FunctionContext.readRangeChain`, read by `chosenOf` in functions/chosenArgument.ts): an
    argument the call boundary left, because an earlier argument draws, is read as its reference when the reader reaches
    it, so its draw keeps its turn.
- The evaluator's own range operator path (`calledReference`) reads a drawing end through the same resolver
  (`drawnEndReference`).
- A lift evaluates the chain once per element, as it evaluates any drawing argument.

## Left out

- A drawing reference call read ahead in a formula with no drawing range chain (`=SUM(RAND(),A1:A4,OFFSET(A1,INT(2*RAND()),0))`
  takes the OFFSET's draw first): no range ends at it, and the read-ahead order there is pinned by other suites.
- An INDEX picking from a range chain (`INDEX((A1:INDEX(…)),0)`) and a chain in FILTER's if_empty or XLOOKUP's
  if_not_found are read as before.
- A reader that classifies its argument itself, reached after an earlier drawing argument (`=CONCAT(RAND(),R)`), still
  answers `#VALUE!`: the reader boundary covers the readers that read through `chosenOf`.
- A chain ending at a choosing call (`A1:IF(…,A1,A3)`) is read as before (it already answered as decided).

## Verification

- `tests/engine/test_rangeChainReadInTurn.ts`: readers × chain shapes × draw scripts against the same formula with each
  drawn decision written as its value (answer and draw count); the issue's families; draw order beside other draws;
  unread branches; missing sheets; the pure predicate both ways.
- Pins in `test_indexRangeEndDrawnChoice.ts` and `test_unionIndexRangeEnd.ts` that held main's wrong answers move to the
  decided answer.
