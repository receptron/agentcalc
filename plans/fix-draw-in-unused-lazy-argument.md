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
by name) and a holder is decided ahead not to read that argument. A holder is decided only when

1. it is XLOOKUP (if_not_found), FILTER (if_empty) or ISOMITTED, not a choosing call;
2. it is an operand of the formula itself, held by groups alone: a call holding it in an argument may read it ahead or
   as a reference (COUNTBLANK, ROWS, ISREF, TYPE, a picking XLOOKUP), and each of those treats text holding a draw
   otherwise than text holding none;
3. its other arguments, as the resolver has rewritten them so far (a reference call in them already resolved counts as
   its reference), name no draw, clock or workbook function, called or handed by name.

Deciding evaluates the holder as written with that argument replaced by a marker string, and gives back any draw it
took (`withDrawsGivenBack`, random.ts). The engine's own evaluation reads the other arguments (unary plus, a return range
ending in a reference call, blank lookup values), so the decision is the holder's own. A failure is undecided, and so is
a probe that drew: a function drawing with its seed left out (LHS, SAMPLE, RANDOM.DRAW) is not named in the list above,
and the draw the probe reaches need not be the one the holder's own evaluation reaches. The holder reads the argument
when a cell of its answer follows the marker: a cell equal to the marker is probed again with a second marker, and only
a cell that changes with it counts.

Anything else is resolved ahead as before.

Measured and rejected:
- holding every drawing call in those arguments: an argument that is then read loses its reference
  (`=TYPE(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,0,0,NOW()*0+3)))` 64 → 16);
- deciding holders inside other calls' arguments, with XLOOKUP's pick narrowed to the arguments it reads: readers that
  check a whole argument for draws (argumentReadAhead, COUNTBLANK, the pick) then answer otherwise
  (`=COUNTBLANK(XLOOKUP(NA(),A1:A2,A1:A2,OFFSET(S!A1,INT(RAND()*0)+2,0)))` `#N/A` → 0).

- `src/engine/heldReferenceCalls.ts` (pure): `leftUntilRead`, the decision; `readsAlikeAhead`.
- `src/engine/pieceByPieceCalls.ts`: `lazyArgumentHolders`, `readsOnlyWhenNeeded`.
- `src/engine/referenceCalls.ts`: both passes ask `leftUntilRead` for each call (a standalone INDEX is passed over
  before it is asked); `decidedUnread` decides a holder, once per holder.
- `src/engine/functions/random.ts`: `withDrawsGivenBack`.

## Scope

- Changed: formulas naming no choosing call or LET, for reference calls answering anew in the if_not_found, if_empty or
  argument of an XLOOKUP, FILTER or ISOMITTED that stands in the formula itself and is decided not to read it.
- Unchanged: every other formula; checked by running main's engine beside this one over generated formulas.
- Not covered (#349 stays open): such a holder inside another call's argument; an argument whose reading cannot be
  decided ahead, including one whose other arguments draw; a held call drawing only through a seed left out
  (`ISOMITTED(OFFSET(A1,SUM(SAMPLE(A1:A2,1))*0,0))`), which is not known to draw and so is resolved ahead; an argument that is read keeps main's reading ahead, so its draw comes before the draws written to its
  left; an unused LET binding's draw (`LET(a,1,b,RAND(),a)`), which the resolver does not take.
