# fix: a drawn choice beside ':' is not read ahead in two places its range is never read (part of #719)

## Finding

`resolveChoiceRanges` (choiceRanges.ts, `resolvedAt`) reads a choosing call beside `:` ahead of the formula, drawing
its condition. Where the range is never read, the draw is taken anyway and the cell's later draws shift: inside a call
refused before its arguments are read (an unknown name, an argument count the function does not take), and after an
operand that already decides the range (an error, a number, text or a calculation to its left in the chain, which
`decidedRange` in evaluator.ts answers without reading the rest).

## Fix

`rangeEndUnread` (unreadRangeEnd.ts, pure) says whether a range end at a place is never read, in permitted forms
only; any other form keeps the read-ahead, so it draws as on main rather than answering differently:

- a call holding the place is refused before reading its arguments, where the call is an ASCII name written against
  its bracket, standing alone (no name character, sheet qualifier or `$` before it);
- the place starts an operand of a range chain whose deciding operand, a value or an error, ends before it;

both only in a formula naming no call `resolveReferenceCalls` reads ahead (OFFSET, INDIRECT, TRIMRANGE, ANCHORARRAY,
INDEX): a choice left written there vetoes that read-ahead for the whole formula, changing a sibling's answer.

Which calls read their arguments is injected: the evaluator answers a registered function taking its written arguments
as it counts them (an empty place it drops; one it refuses counts as read), or any name a LET, a LAMBDA or a defined
name may bind (`readsArgumentsIn`), so a call of a bound LAMBDA keeps its read-ahead. `resolvedAt` leaves a choice at
an unread end as written, beside the existing `insidePieceByPieceCall` gate.

## Verification

- `tests/engine/test_choiceRangeUnread.ts`: the issue's rows and their siblings draw only the trailing RAND with RAND
  scripted; where the range is read, answers and draws are pinned at main's (an empty place dropped, a calculation, a
  signed group, an intersection, a reference call). `rangeEndUnread` pinned both ways, including the forms it leaves.
- Old against new over generated formulas (choices with and without a draw, as either end of each range shape, under
  each caller), on the first head; the forms review found since are pinned in the suite instead.

## Left for #757

Each keeps main's read-ahead, so no answer changes against main: an unknown call where the formula holds any LET or LAMBDA, a
deciding operand in an inner chain, a deciding operand after an unresolved call, an empty place refused before the
range, a calculation deciding the chain, a call name that is not ASCII or not written against its bracket, and any
shape in a formula naming a reference call or INDEX.
