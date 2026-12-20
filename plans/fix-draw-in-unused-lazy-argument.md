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

The rule, as what is held back: a reference call in an argument read only when needed (`heldBackPositions`) is left as
written, to be resolved when that argument is read, when the formula names a choosing call or LET (as before), or when
the call's own text may answer anew (RAND, RANDBETWEEN, RANDARRAY, NOW, TODAY or a workbook function, called or handed
by name) and some call holding it there is decided ahead not to read that argument. Deciding ahead reads the holder's
other arguments, so it is done only when they answer alike: XLOOKUP reads if_not_found when one lookup value matches
nothing, FILTER reads if_empty when nothing is kept, ISOMITTED never reads its argument. Anything else, an argument that
is read or one that cannot be told ahead (an array of lookup values, a draw among the other arguments), is resolved
ahead as before, since many readers of a reference (TYPE, ISREF, CELL, AREAS, a range ending in the call) need it
written as one.

Holding every drawing call in those arguments was measured and rejected: an argument then read loses its reference
(`=TYPE(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,0,0,NOW()*0+3)))` 64 → 16, `=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:OFFSET(A1,RAND()*0+2,0)))`
3 → `#VALUE!`).

XLOOKUP's found reference: the picking reading (`pickedArgument`, chosenArgument.ts) refused any XLOOKUP whose text
draws, so a call held in its unread if_not_found would lose the reference XLOOKUP finds. It now checks only the arguments
the pick reads (`readsAlikeAhead`), handing if_not_found on as written.

- `src/engine/heldReferenceCalls.ts` (pure): `leftUntilRead`, the decision; `readsAlikeAhead`, whether a call's
  arguments other than those read only when needed answer alike.
- `src/engine/pieceByPieceCalls.ts`: `lazyArgumentHolders` (the calls whose argument read only when needed holds a
  position) and `readsOnlyWhenNeeded`.
- `FunctionDefinition.readsArgumentWhenNeeded` (registry.ts), set for XLOOKUP, FILTER and ISOMITTED.
- `src/engine/referenceCalls.ts`: both passes ask `leftUntilRead` for each call, with the call's own text.

## Scope

- Changed: formulas naming no choosing call or LET, for reference calls in XLOOKUP's if_not_found, FILTER's if_empty,
  ISOMITTED's argument whose own text may answer anew and whose argument is decided unread; and XLOOKUP calls whose
  if_not_found draws, read as the reference they find.
- Unchanged: every formula whose reference calls in those arguments answer alike; checked by running main's engine
  beside this one over generated formulas.
- Not covered: an argument read, or one that cannot be decided ahead, keeps main's reading ahead (its draw is taken
  before the draws written to its left); an unused LET binding with a draw (`LET(a,1,b,RAND(),a)` takes the draw), where
  the resolver is not involved.
