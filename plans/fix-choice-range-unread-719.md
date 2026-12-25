# fix: a drawn choice beside ':' is not read ahead in two places its range is never read (part of #719)

## Finding

`resolveChoiceRanges` (choiceRanges.ts, `resolvedAt`) reads a choosing call beside `:` ahead of the formula, drawing
its condition. Where the range is never read, the draw is taken anyway and the cell's later draws shift: inside a call
refused before its arguments are read (an unknown name, an argument count the function does not take), and after an
operand that already decides the range (an error, a number, text or a calculation to its left in the chain, which
`decidedRange` in evaluator.ts answers without reading the rest).

## Fix

`rangeEndUnread` (unreadRangeEnd.ts, pure) says whether a range end at a place is never read: a call holding it is
refused before reading its arguments, or the place starts an operand of a range chain whose deciding operand ends
before it (`rangeChains`,
`decidingOperand`). Which calls read their arguments is injected: the evaluator answers a registered function taking
its written arguments as it counts them (an empty place it drops, an empty place it refuses counted as read), or any name a LET, a LAMBDA or a defined name may bind (`readsArgumentsIn`), so a call of a bound
LAMBDA keeps the read-ahead it had. `resolvedAt` leaves a choice at an unread end as written, beside the
existing `insidePieceByPieceCall` gate.

## Verification

- `tests/engine/test_choiceRangeUnread.ts`: the issue's rows and their siblings draw only the trailing RAND with RAND
  scripted; a range that is read still draws its choice first. `rangeEndUnread` pinned both ways.
- Old against new over generated formulas (choices with and without a draw, as either end of each range shape,
  under each caller): with no draw every answer is the same; with a draw, answers differ only where the range is
  never read (a refused call or a deciding operand).

## Left for #757

Each keeps main's read-ahead, so no answer changes: an unknown call where the formula holds any LET or LAMBDA, a
deciding operand in an inner chain, a deciding operand after an unresolved call, and an empty place refused before the
range.
