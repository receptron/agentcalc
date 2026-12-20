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
the call's own text may answer anew: it calls RAND, RANDBETWEEN, RANDARRAY, NOW, TODAY or a workbook function, or hands
one to a helper by name. Any other call is resolved ahead as before, so a range ending in one keeps its reference
(`=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:INDEX(A1:A12,3)))` stays 3). A call left as written is resolved when the argument is
evaluated, and a range operand that is a call is read as a reference then.

- `src/engine/heldReferenceCalls.ts` (pure): the decision, from whether an argument read only when needed holds the
  call, whether the formula names a choosing call, and whether the call answers alike.
- `src/engine/referenceCalls.ts`: both passes ask it for each call, with the call's own text.

## Scope

- Changed: formulas naming no choosing call or LET, for reference calls in XLOOKUP's if_not_found, FILTER's if_empty,
  ISOMITTED's argument whose own text may answer anew.
- Unchanged by construction: every formula whose reference calls in those arguments answer alike; checked by running
  main's engine beside this one over generated formulas.
- Not covered: an unused LET binding with a draw (`LET(a,1,b,RAND(),a)` takes the draw); the resolver is not involved.
