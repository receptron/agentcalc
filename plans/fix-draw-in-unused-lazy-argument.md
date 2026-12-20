# Fix: a draw in a reference call inside an argument read only when needed is taken ahead (#349)

## Problem

`resolveReferenceCalls` (referenceCalls.ts) replaces each OFFSET, INDIRECT, TRIMRANGE and ANCHORARRAY call, and each
INDEX call ending a range, by the reference it names before the formula is evaluated, evaluating the call's own
arguments to do so. In a formula naming no IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET or LAMBDA it does this for every
call, also one in an argument read only when needed: XLOOKUP's if_not_found, FILTER's if_empty, ISOMITTED's argument.
A draw in such a call is then taken even when the argument is never read, and a draw read ahead is taken before the
draws written to its left, so later draws shift: `=XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))&"|"&RAND()` with 1 in A1
shows the second draw, not the first.

Formulas naming one of those calls are not affected: a formula that draws takes the path that resolves nothing ahead,
and the calls themselves read their arguments when needed.

## Change

The rule, as what is set aside: before the resolver's passes, in a formula naming no choosing call or LET, an argument
read only when needed (XLOOKUP's if_not_found, FILTER's if_empty, ISOMITTED's argument) is written as an inert string,
the marker it was decided with, when

1. it holds a reference call the resolver resolves ahead (OFFSET, INDIRECT, TRIMRANGE, ANCHORARRAY, or INDEX ending a
   range) whose own text may answer anew (a draw, the clock or a workbook function, called or handed by name);
2. its holder is an operand of the formula itself, held by groups alone: a call holding it in an argument may read it
   ahead or as a reference (COUNTBLANK, ROWS, ISREF, TYPE), and each of those treats it as main does only if it is left
   as main leaves it;
3. the holder's other arguments, as written, name no draw, clock or workbook function;
4. the holder, evaluated with that argument replaced by the marker and its draws given back (`withDrawsGivenBack`,
   random.ts), fails nowhere, draws nothing, and answers no cell that follows the marker (a cell equal to the marker is
   probed again with a second marker; only a cell that changes with it counts as read).

The holder's own evaluation reads exactly what the probe read, so the formula answers as it does with the argument
written as the marker: the reference calls in it are neither resolved nor drawn, and nothing is left in the text for
another reader (an operator taking the reference XLOOKUP finds, `referencedOperands` and `pickedArgument`) to see as
answering anew. A probe that drew is undecided because a function drawing with its seed left out (LHS, SAMPLE,
RANDOM.DRAW) is not in the list of item 3, and the draw the probe reaches need not be the one the holder reaches.
Each holder is decided once, before any rewriting, however many calls the argument holds.

Anything else is resolved ahead as before.

Measured and rejected:
- holding every drawing call in those arguments as text: an argument that is then read loses its reference
  (`=TYPE(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,0,0,NOW()*0+3)))` 64 → 16);
- holding the calls of an argument decided unread as text: readers that check a whole argument for draws then answer
  otherwise, inside another call's argument (`=COUNTBLANK(XLOOKUP(NA(),A1:A2,A1:A2,OFFSET(S!A1,INT(RAND()*0)+2,0)))`
  `#N/A` → 0) and under an operator (`=XLOOKUP(1,A1:A2,A11:B12,OFFSET(A1,RAND()*0,0))&"!"` `!` → `0!`).

- `src/engine/heldReferenceCalls.ts` (pure): `readsAlikeAhead`, `argumentSpan`.
- `src/engine/pieceByPieceCalls.ts`: `lazyArgumentHolders`, `readsOnlyWhenNeeded`.
- `src/engine/referenceCalls.ts`: `withUnreadArgumentsSetAside` ahead of both passes; `decidedUnread`, `markedCells`.
- `src/engine/functions/random.ts`: `withDrawsGivenBack`.

## Scope

- Changed: formulas naming no choosing call or LET, with a reference call answering anew in the if_not_found, if_empty
  or argument of an XLOOKUP, FILTER or ISOMITTED that stands in the formula itself and is decided not to read it.
- Unchanged: every other formula; checked by running main's engine beside this one over generated formulas.
- Not covered (#349 stays open): such a holder inside another call's argument; an argument whose reading cannot be
  decided ahead, including one whose holder's other arguments draw or hold a reference call that draws; a held call
  drawing only through a seed left out (`ISOMITTED(OFFSET(A1,SUM(SAMPLE(A1:A2,1))*0,0))`), which is not known to draw
  and so is resolved ahead; an argument that is read keeps main's reading ahead, so its draw comes before the draws
  written to its left; an unused LET binding's draw (`LET(a,1,b,RAND(),a)`), which the resolver does not take.
