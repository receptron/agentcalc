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

The rule says what is PERMITTED (`plainDecision.ts`): IF, IFS (in pairs), CHOOSE or SWITCH with no array constant or
range in it, every call in it given an argument count it takes, naming no missing sheet, where the text read around the
call draws nothing and miscounts no call. Anything else is left as before; this deliberately refuses some safe forms
(a decision beside another draw, a nested lift that would not lift).

## Tests

`tests/engine/test_drawnChoiceValueRangeEnd.ts`: generated IF, CHOOSE, IFS and SWITCH choices of values and cells, at
either end of a range, under callers drawing nowhere else, each against the same decision bound by `LET` (answer and
draws); one left in an argument never read draws nothing; forms outside the permitted shape answer and draw as main
does; a drawing answer is left as before; two choices at both ends answer as their LET form.

## Left open

- The decision is still drawn ahead of draws written before it, as for a chosen cell
  (`=RAND()+ISERROR(SUM(IF(RAND()<0.5,2,A1):A3))`).
- A formula whose piece read around the call draws nothing, though the whole formula draws elsewhere, can still take
  the decision once while main took it several times, in an order neither matches the LET form
  (`=ISERROR(SUM(IF(RAND()<2,2,A1):A3))+RAND()+SUM(OFFSET(A1,RAND(),1))`: reference calls are resolved ahead, #704).
- A choice of a table (`IF(RAND()<0.5,{1,2},2):A3`), or with a drawing answer, is still decided more than once.
