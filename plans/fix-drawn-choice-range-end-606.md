# fix: a drawn choice of one value written as a range end is decided once (part of #606)

## Problem

`resolveChoiceRanges` (choiceRanges.ts) decides a choosing call beside `:` ahead, to write in the cell it chooses. Where
it chooses a value rather than a cell, the call was left as written, and the range read it again: a decision that draws
was drawn twice or more (`=SUM(IF(RAND()<0.5,2,A1):A3)` drew twice, `=SUM(A1:IF(RAND()<2,1,A2))` four times), and a
later decision could choose another argument.

## Fix

Where the call is IF, IFS, CHOOSE or SWITCH, its first argument draws and its other arguments answer alike, and the
decision just taken chooses one value (written out, `writtenValue.ts`, or a value by its grammar, `valueGrammar.ts`),
that value is calculated once and the call is replaced by the error the range end then answers (`endErrorCode`, as a
catcher's calculated first argument already is in passedReference.ts). The decision is then never drawn again, and the
answer is the one the same decision bound by `LET` gives.

A choice with a drawing answer, a deciding argument that draws nothing, or a chosen table is left as before.

## Tests

`tests/engine/test_drawnChoiceValueRangeEnd.ts`: generated IF, CHOOSE and IFS choices of values and cells, at either
end of a range, under several callers, each against the same decision bound by `LET` (answer and draws); one left in
an argument never read draws nothing; a drawing answer is left as before; two choices at both ends decide once each.

## Left open

- The decision is still drawn ahead of draws written before it, as for a chosen cell
  (`=RAND()+ISERROR(SUM(IF(RAND()<0.5,2,A1):A3))`).
- A choice of a table (`IF(RAND()<0.5,{1,2},2):A3`), or with a drawing answer, is still decided more than once.
