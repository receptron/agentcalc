# fix: a range ending at a drawn reference call is read in its turn, as the reference it names (#823)

## Finding

After #857 and #885, a range chain ending at an INDEX, OFFSET or INDIRECT whose position, area or text is drawn still
answered `#VALUE!`, a wrong count, or a draw out of its written order wherever #857's whole-cell rewrite did not reach:
a reader inside an operator or a lifted call, beside a reference call or a choice, after an earlier draw, a chain naming
a sheet, two drawing ends, OFFSET and INDIRECT ends, positions beyond #857's permitted form, COUNTIF/SUMIF and the table,
text, matrix and cash-flow readers. Two causes:

1. A reader reached the chain as text it did not take for a reference (`answersTable` excludes a chain decided by a call), evaluated it, and got a table where it reads one value (`scalarOf` → `#VALUE!`), or read nothing at all (COUNTIF's criteria range).
2. `resolveIndexRanges` and `resolveOffsetAndIndirect` (referenceCalls.ts) read a drawing call ahead, right to left, so a later drawing end took its draw before an earlier `RAND()`; a union's INDEX read ahead in cell mode drew, found no single cell and was drawn again.

## Change (the owner's direction: one shared lazy resolver; a lift draws once per element)

- `rangeChainCallEnds.ts` (pure): whether an argument is one range chain ending at a reference call, each operand a written reference or a call that always names a reference or fails (INDEX naming one, `picksWrittenReference`, no position itself a chain; OFFSET of a written reference or INDIRECT, none of whose arguments answers a table), its ends in written order, a call spelled with a space before its bracket read as the call. `draws` counts a drawing function handed on by name.
- `rangeChainReadAhead.ts` (`readsInTurn`, `readsCellInTurn`): the one shape read in turn, stated as what is permitted, so a shape nobody listed keeps the reading it had. Drawing chains written as whole arguments of one call, outside the arguments that call reads only when needed (`heldBackPositions` of the call's own text) and the places it lifts over (`liftedOnce`); a draw written before them only outside that call with the call at the top of the formula, or in an earlier argument of an aggregate reading its arguments in written order; a draw written after them, inside a bracket holding them, only in such an aggregate or a catcher's fallback (`IFERROR`, `IFNA`); no drawing choice outside them that may answer anything but a constant, which the evaluator may decide ahead (heldDecisions.ts); every drawing reference call of the formula an end of one of them, so a chain nested in an end's position refuses the formula. Every entry point below reads in turn only for a cell formula of that shape, so a refused formula reads as on main.
- `rangeChainReference.ts`: the shared resolver. Each call end is read once, left to right (INDEX in area mode, its drawing positions decided in written order when its area draws; OFFSET and INDIRECT through `resolvedCall`); the first failure is the whole's; the ends are joined on their sheets (`joinedEnds`, now exported) and bounded as the evaluator bounds chains; a chain naming a missing sheet is #REF! with nothing drawn.
- It is reached at three entry points, each only for such a cell formula: the call boundary (`withRangeChainsRead`, every chain argument up to the first other argument that may draw), the reader boundary (`FunctionContext.readRangeChain`, read by `chosenOf`), and the range operator path (`calledReference`, a written drawing end only; a choice's pick reads as before).

## Left out

- Any formula the shape refuses reads as on main: a plain drawing reference call with no chain read in turn (`=SUM(RAND(),A1:A4,OFFSET(A1,INT(2*RAND()),0))`, the issue's last comment), a drawing reference call beside a chain that ends none (`=SUM(R,OFFSET(A1,INT(2*RAND()),0))`), chains in two calls, a chain nested in an end's position, a chain in a union, under an operator, lifted over, held back by its own call, after a draw a reader may take out of order (`SUMIF`, `MATCH`), beside a drawing choice answering a reference (`IF(RAND()<0.5,A2,A1)`), or before a draw a lift or a reader may take first (`LARGE(R,1+INT(A1:A2*RAND()))`, a `SUMIF` holding the chain's call).
- A chain naming a missing sheet answers `#REF!`, but the kept-table reading ahead (computedRangeReads.ts) still draws its position first, as on main.
- A reader that classifies its argument itself, reached after an earlier drawing argument (`=CONCAT(RAND(),R)`).
- A non-drawing chain beside a choice (`=SUM(A1:INDEX(A1:A4,2),IF(TRUE,0,0))`) still answers `#VALUE!`.
- An INDEX picking from a range chain (`INDEX((A1:INDEX(…)),0)`) and a chain ending at a choosing call (`A1:IF(…)`).

## Verification

- `tests/engine/test_rangeChainReadInTurn.ts`: readers × chain shapes × draw scripts against the same formula with each drawn decision written as its value (answer and draw count); the issue's families; draw order beside other draws; unread branches; missing sheets; the pure predicate both ways.
- Pins in `test_indexRangeEndDrawnChoice.ts` and `test_unionIndexRangeEnd.ts` that held main's wrong answers move to the decided answer.
