# fix: a drawing catcher beside ':' draws before a drawn choice written to its right (#978)

## Problem

`=COUNTIF(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,A4),1)` (and the same with the fallback `A1:A2`) took the
IF's draw first: `resolveChoiceRanges` replaces choosing calls last first, and once the IF is replaced by its cell the
catcher's read-ahead check sees no other draw and reads the catcher ahead after the IF. LET binding the catcher
(`=LET(d,IFERROR(…),COUNTIF(d:IF(…),1))`) draws in written order.

## Rule (what is permitted)

Before the last-first pass, each catcher (IFERROR or IFNA, bracket touching the name), in written order, is read ahead
first where all of these hold, and nowhere else:

- its call has two arguments and draws, its first answers a value by its grammar (valueGrammar.ts; one that may answer
  a reference would lose it, read ahead as a value), its fallback is a reference on this sheet holding only written
  values away from the formula's cell (one that may read that cell would read it in a loop), and nothing written
  before it draws;
- every choosing call written after it that ends a range (IF, IFS, CHOOSE, SWITCH, LET) and draws always answers one
  of the cells written in it (drawnCellChoice.ts: IF of a drawn comparison and two cells; IFS ending in TRUE; CHOOSE of
  RANDBETWEEN within its count; SWITCH with a default and written case values; every token written exactly, ordered
  bounds, numbers that are finite doubles, no more arguments than SWITCH takes), and there is at least one such call;
- the checks the catcher's read-ahead already passes: it stands in no argument read only when needed, no reference
  call is held back, and no OFFSET base is computed once it is held;
- the formula is not a catcher chain (catcherRangePartner.ts), which keeps its own written-order reading;
- the catcher itself may be read ahead as passedReference.ts permits (unchanged).

Every draw after the catcher is then taken after it: the later choices by the pass, the rest when the formula is
evaluated. Anything else reads as on main.

## Left out

- A drawing range choice after the catcher that may answer no cell, fail, or answer a value, call or LET: the
  catcher's error code written beside one left unresolved reads differently, so these keep main's order.
- A catcher whose first argument may answer a reference (`IFERROR(IF(RAND()<0.5,1/0,A1),A1)`; on main too, #989).
- A catcher whose fallback is not a reference holding only written values (the formula's own cell, a formula cell).
- Where the LET form departs from written order for its own reason (a drawing catcher's name ending a range beside
  INDIRECT, #990), the written-order answer is kept.
- A catcher inside an argument read only when needed (XLOOKUP's fallback): the drawn IF beside it is still decided at
  the formula's level (#719).
- A fallback holding an error answers its error code, not the reference (#841).

## Verification

- `tests/engine/test_catcherBeforeLaterChoice.ts`: the issue's rows under every scripted order answer and draw as the
  LET form; shapes outside the rule read as main.
- Unit cases for `laterRangeChoices` and `choosesDrawnCell`.
- Old-vs-new over generated catchers and choices beside `:` under scripted draws, compared with the LET form.
