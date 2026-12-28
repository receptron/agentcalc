# fix: an OFFSET whose reference a choice computes reads as its reference at a range end (#638)

## Finding

`resolveReferenceCalls` (referenceCalls.ts) reads a formula's reference calls ahead beside a choosing call only where no
call computes an OFFSET's reference (`computesAnOffsetBase`, #346): read ahead, a base answering an error or a value
would lose OFFSET's own error. So `=SUM(OFFSET(IF(TRUE,A3),0,0):A4)` kept the OFFSET as a call beside `:`, which the
range read as `#VALUE!`, though `=OFFSET(IF(TRUE,A3),0,0)` alone answers A3.

## Fix

Stated as what is permitted; any other formula is read as on main.

- `computedOffsetRule.ts` (pure): `mayResolveComputedOffset` permits one OFFSET call whose reference a call computes when
  it calls nothing but IF, IFS, CHOOSE, SWITCH, LET, INDEX, OFFSET, AND, OR and NOT; every argument those calls decide
  by (a condition, a CHOOSE index, SWITCH's value and cases, INDEX and OFFSET positions and moves, all of AND/OR/NOT)
  is read whole as numbers, logicals, comparisons, brackets and permitted calls, so no cell or name can hide in it;
  every argument they answer (a branch, a choice, a LET binding or calculation, INDEX's area, OFFSET's reference) is
  only a cell, a range of two cells, a name the LET around it binds (letters and underscores only) or a permitted call,
  never a value, comparison or other name, and a
  bracketed union only as INDEX's area, where INDEX picks one of it; and it names no sheet and holds no text, array,
  arithmetic or space.
  Such a call reads no cell's value (so no circle closes and no text is coerced against the clock's year), draws
  nothing, charts nothing and calls nothing back.
- `referenceCalls.ts`: `readsAheadBesideChoice` reads the formula's reference calls ahead, as it would with no computed
  base, when a reader (`referenceOf`) is given and every outermost OFFSET whose reference a call computes is permitted
  and stands where the evaluator reads it: not in an argument read only when needed (`heldBackPositions`), nor in a
  call refused for its argument count (`standsUnread`).
  A formula holding an OFFSET that does not stand as a call of its own (after a sheet, a name or a digit of any script:
  `Sheet2!OFFSET(`, `$OFFSET(`, `２OFFSET(`) is read as on main.
- `computedOffsetResolution.ts`: the outermost such OFFSETs are resolved first, each whole and once; only then are the other
  reference calls resolved. Where any of them names no single reference (an unmatched IFS or SWITCH, an unknown name,
  an untaken IF with no other branch, a move off the sheet), the whole formula is left as written, so it answers as on
  main and no other reference call is read ahead.

## Accepted

- Resolved ahead, a permitted OFFSET's own calls (only those listed above, which have no effect but their answer) may
  be called where main calls none: where an earlier range end fails first, main's reading skipped the base, or the
  formula is then left as written.
- Where the range now answers instead of `#VALUE!`, what follows it in the formula is evaluated as in the formula
  written out (a later draw, clock read or callback main never reached). That is the fix, not work done ahead.

## Checked

- Generated range ends and other places over computed bases (permitted and not: cells deciding, text cells, catchers,
  draws, INDIRECT, missing sheets, the formula's own cell), moves including cells, failures and a choice, in places
  including a failed left end, an arity-refused outer call, untaken and taken branches, an earlier `NA()`, `IFERROR`,
  `AREAS` and `COUNTBLANK`, on two grids (one with a text date and a cell reading the formula's own cell), old against
  new: every changed answer equals the formula with the base's reference written out; no draw or clock read is added;
  where an answer is unchanged, only the permitted calls are called more often.
- Review round 6's repros keep main's answers and counts: a spaced call in a LET binding, a sheet-qualified OFFSET,
  and an OFFSET after a full-width digit.
- Review round 5's repros keep main's answers and counts: a LET binding to a name run on with a cell, taken or in an
  untaken branch; an outer OFFSET failing over a computed inner one beside other calls; an OFFSET run on from a name.
- Review round 4's repros keep main's answers and counts: a failed or held computed OFFSET beside a successful one or
  beside other reference calls, a chosen union or a range of a name in a LET binding, and a cell run on from a digit or
  dot in a condition.
- Review round 3's repros keep main's answers and counts: a LET binding or answered comparison reading the formula's
  own cell after a failed left end, and unmatched or unnamed references (`#N/A`, `#NAME?`, `COUNTBLANK`'s 0).
- Review round 2's repros keep main's answers and counts: a failed left end, a refused outer call, text cells in
  positions, and pure handlers where the range is reached.
