# fix: a drawn choice of one value written as a range end is decided once (part of #606)

## Problem

`resolveChoiceRanges` (choiceRanges.ts) decides a choosing call beside `:` ahead, to write in the cell it chooses. Where
it chooses a value rather than a cell, the call was left as written, and the range read it again: a decision that draws
was drawn twice or more (`=SUM(IF(RAND()<0.5,2,A1):A3)` drew twice, `=SUM(A1:IF(RAND()<2,1,A2))` four times), and a
later decision could choose another argument.

## Fix

Where the call is IF, IFS, CHOOSE or SWITCH, its first argument draws and its other arguments answer alike, and the
decision just taken chooses one value written out (`writtenValue.ts`),
that value is calculated once and the call is replaced by the error the range end then answers (`endErrorCode`, as a
catcher's calculated first argument already is in passedReference.ts). The decision is then never drawn again, and the
answer is the one the same decision bound by `LET` gives.

The rule says what is PERMITTED (`plainDecision.ts`), and anything else is left as before; it deliberately refuses
some safe forms. Permitted: IF, IFS (in pairs), CHOOSE or SWITCH whose first argument calls only RAND or RANDBETWEEN and
whose other arguments are each a written value or one cell, with no array constant, range, sheet mark, percent or
spaced bracket in it; the range's other end one cell touching the operator, the range the whole formula or a whole argument of SUM, ROWS,
COLUMNS, COUNT, COUNTA, AVERAGE, MIN, MAX or PRODUCT held by no other call, in the cell's own formula as written (a
piece a reference call or a catcher reads on its own, maybe more than once, is left as before); the text
read around the call drawing nothing and miscounting no call; and no missing sheet named in the call.

## Tests

`tests/engine/test_drawnChoiceValueRangeEnd.ts`: generated IF, CHOOSE, IFS and SWITCH choices of written values and
cells, at either end of a range, under callers drawing nowhere else, each against the same decision bound by `LET` (answer and
draws); one left in an argument never read draws nothing; forms outside the permitted shape answer and draw as main
does; a drawing answer is left as before; two choices at both ends answer as their LET form; the permitted shapes in
both directions.

## Left open

- The decision is still drawn ahead of draws written before it, as for a chosen cell
  (`=RAND()+ISERROR(SUM(IF(RAND()<0.5,2,A1):A3))`).
- A formula whose piece read around the call draws nothing, though the whole formula draws elsewhere, can still take
  the decision once while main took it several times, in an order neither matches the LET form
  (`=ISERROR(SUM(IF(RAND()<2,2,A1):A3))+RAND()+SUM(OFFSET(A1,RAND(),1))`: reference calls are resolved ahead, #704).
- A choice of a table (`IF(RAND()<0.5,{1,2},2):A3`), or with a drawing answer, is still decided more than once.
