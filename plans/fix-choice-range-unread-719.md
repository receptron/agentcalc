# fix: a drawn choice beside ':' is read ahead only where its range is read (#719)

## Finding

`resolveChoiceRanges` (choiceRanges.ts, `resolvedAt`) reads a choosing call beside `:` ahead of the formula, drawing
its condition. Where the range is never read, the draw is taken anyway and the cell's later draws shift: inside a call
refused before its arguments are read (an unknown name, an argument count the function does not take), and after an
operand that already decides the range (an error, a number, text or a calculation to its left in the chain, which
`decidedRange` in evaluator.ts answers without reading the rest).

## Fix

`rangeEndUnread` (unreadRangeEnd.ts, pure) says whether a range end at a place is never read: a call holding it is
refused before reading its arguments, or an operand before it in its range chain decides the range (`rangeChains`,
`decidingOperand`). Which calls read their arguments is injected: the evaluator answers a registered function taking
that argument count, or any name a LET, a LAMBDA or a defined name may bind (`readsArgumentsIn`), so a call of a bound
LAMBDA keeps the read-ahead it had. `resolvedAt` leaves such a call as written, beside the existing
`insidePieceByPieceCall` gate.

## Verification

- `tests/engine/test_choiceRangeUnread.ts`: the issue's rows and their siblings draw only the trailing RAND with RAND
  scripted; a range that is read still draws its choice first. `rangeEndUnread` pinned both ways.
- Old against new over generated formulas (choices with and without a draw, as either end of thirteen range shapes,
  under fifteen callers): with no draw every answer is the same; with a draw, answers differ only where the range is
  never read (a refused call or a deciding operand).
