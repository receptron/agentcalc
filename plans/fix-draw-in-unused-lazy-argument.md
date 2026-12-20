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

The rule, as what is resolved with its draws given back: before the resolver's passes, in a formula naming no choosing
call or LET, an argument read only when needed (XLOOKUP's if_not_found, FILTER's if_empty, ISOMITTED's argument) is
resolved as the passes would resolve it, with the draws that takes given back (`withDrawsGivenBack`, random.ts), when

1. it holds a reference call the resolver resolves ahead (OFFSET, INDIRECT, TRIMRANGE, ANCHORARRAY, or INDEX ending a
   range), named as the passes read names, whose own text may answer anew (a draw, the clock or a workbook function,
   called or handed by name);
2. its holder is an operand of the formula itself, held by groups alone, and named as the passes read names: a call
   holding it in an argument may read it ahead or as a reference (COUNTBLANK, ROWS, ISREF, TYPE);
3. the argument as the parser reads it is the argument as its span reads it (malformed text is left to the passes);
4. the holder's other arguments, as written, name no draw, clock or workbook function, and the argument itself calls
   only built-in functions and hands no workbook function by name;
5. the holder, evaluated with that argument replaced by a marker string and its draws given back, throws nothing (any
   throw is undecided, so the formula's own evaluation picks which failure it reports),
   draws nothing, and answers no cell that follows the marker (a cell equal to the marker is probed again with a second
   marker; only a cell that changes with it counts as read).

The argument is then written as a placeholder: a whole double-quoted literal, which the passes do not read, holding
NUL, a tag no literal of the formula spells that way, and its number. Once the passes are done, every placeholder is
written back in one pass, and only where a whole double-quoted literal, read as the engine reads literals, is one, so
the formula's own strings and the sheet names the passes write stay as they are. A formula whose brackets do not pair
by kind, or that draws a chart (SPARKLINE called or handed by name, written or through a defined name: it records the last chart drawn in the
cell, which deciding ahead would reorder), is left to the passes as they stand. The argument is thus resolved by one
run of the passes, as in place (a second run would resolve further: an INDEX ending a range whose
base the first run resolved). The text then is the text the passes give, so every reader of the formula (an operator taking the reference XLOOKUP
finds, `referencedOperands`, `pickedArgument`, a whole-text check for draws) sees what it sees on main: calls the passes
leave as text stay text, a draw beside the call stays, and the formula's own strings stay as written. Deciding and resolving ahead may read no formula or spilled cell and no cell a table still to be calculated may reach:
either refuses the decision before anything is calculated, probed or recorded (`speculativeReads.ts`, through the
calculator's `getRawValue` and the sheet's `ensureSpillsReaching`), and the passes then resolve the argument as
they stand. An argument calling a workbook function, or handing one by name, is left to the passes too: such a
function may keep state between calls, which a call ahead would change. Within those limits only the draws differ, and the holder never reads the
argument they went into. This is not a licence to write any value-neutral draw as a value: a draw beside the call
changes how the argument is read once written as a value, so the generated oracle keeps to draws inside the call's
own arguments where the call is resolved and none is left as text, and the rest (a draw beside the call, or in an INDEX
the passes leave as text) is compared with main. A probe that drew is undecided because a function drawing with its seed left out (LHS,
SAMPLE, RANDOM.DRAW) is not in the list of item 4, and the draw the probe reaches need not be the one the holder
reaches. Each holder is decided once, on the formula as written, however many calls the argument holds: the holders
are disjoint, so the formula is blanked and scanned once and the placeholders written in one pass.

Anything else is resolved ahead as before.

Measured and rejected:

- holding every drawing call in those arguments as text: an argument that is then read loses its reference
  (`=TYPE(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,0,0,NOW()*0+3)))` 64 → 16);
- holding the calls of an argument decided unread as text: readers that check a whole argument for draws then answer
  otherwise, inside another call's argument (`=COUNTBLANK(XLOOKUP(NA(),A1:A2,A1:A2,OFFSET(S!A1,INT(RAND()*0)+2,0)))`
  `#N/A` → 0) and under an operator (`=XLOOKUP(1,A1:A2,A11:B12,OFFSET(A1,RAND()*0,0))&"!"` `!` → `0!`);
- writing an argument decided unread as an inert string: calls the passes leave as text, and draws beside the call,
  then vanish, so an operator reading the found reference sees blanks otherwise
  (`=XLOOKUP(1,A1:A2,A11:B12,OFFSET(A1,RAND()*0,0)+RAND()*0)=""` `{FALSE,FALSE}` → `{TRUE,TRUE}`).

- `src/engine/heldReferenceCalls.ts` (pure): `readsAlikeAhead`, `argumentSpan`, `placeholderTag`, `doubleQuotedLiterals`,
  `withPlaceholders`, `withPlaceholdersRestored`, `bracketsPair`.
- `src/engine/pieceByPieceCalls.ts`: `holdersInFormulaAt` (one pass over the text for every call asked about),
  `readsOnlyWhenNeeded`.
- `src/engine/referenceCalls.ts`: `unreadArgumentsResolved` ahead of both passes (`resolvedByPasses`, the passes
  as main runs them); `decidedUnread`, `markedCells`, `namedAlone`.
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
