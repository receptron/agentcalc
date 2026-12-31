# fix: a catcher range end as an outer choice's deciding argument is read as the range (#983)

## Finding

With A1 = 1 and A2 = 2, `=IFNA(IFERROR(1/0,A1):A2,5)` answered #VALUE! where `=IFNA(A1:A2,5)` spills 1, 2; so did
an outer IF, IFS, CHOOSE, SWITCH or IFERROR, and an inner IFNA or a catcher with a plain-cell first argument.

`choiceRanges.ts` replaces a catcher ending a range by the cell it passes, but leaves one inside a choosing call as
written (`insidePieceByPieceCall`), so a branch never taken is never decided. The outer call then classified its
deciding argument by its written operands: it lifted over the catcher call, read one value, and the range made of
that value and A2 answered #VALUE!.

## Fix

A cell-level permit, decided once on the cell's formula as written (`decidingRangeEnd.ts`): the range, its other
end one A1-style cell and `:` touching both, is the whole first argument of an IF, IFS, CHOOSE, SWITCH, IFERROR or
IFNA whose name touches its bracket, and that call is the whole formula or, the same way, the whole first argument of
another. A first argument is evaluated whatever the call decides, once the call is read at all, so replacing the catcher there decides nothing a
branch not taken would. Spaces, grouping brackets, an operation, a sheet name, a later argument or a reader around it
are refused.

Inside the permit, and only for IFERROR and IFNA, the catcher is replaced as one at the top level of the formula is,
where the evaluator's text is the cell's own formula as written (a text already rewritten, spaces closed or a slice
written in, is refused), every choosing call around the catcher is given a count it takes, IFS in pairs included (a
call refused for its count reads nothing),
the rest of the formula, with the catcher written as one cell, passes the existing error-passing permit
(`errorPassingPermit.ts`: no whole row or column, no other range operator beside a call, no draw, no callback, only
plain names), and the whole formula, the catcher included, writes only plain names, calls nothing back and writes no name
that answers anew (`writesDrawingName`; `passesDecidingErrorsAround`). The catcher's calculated first argument may then be
read ahead, since it is the first thing the formula evaluates. Anything outside reads as on main.

## Left out

- A calculated first argument whose fallback holds an error still answers the error, as at the top level (#991):
  `=IFNA(IFERROR(1/0,A1):A2,5)` with A1 `=NA()` answers 5, not 5, 2. So this is part of #983.
- An inner IF, CHOOSE or another choosing call that is no catcher, in the same place, still answers #VALUE!.
- A formula that writes a name that answers anew anywhere (`writesDrawingName`), the catcher's first argument included: a drawn decision
  is held and decided apart from the cell's formula (`heldDecisions.ts`), where the permit cannot see it, so such a
  formula reads as on main.
- `$` or a quoted sheet anywhere in the formula, and a reference call held back elsewhere in it (OFFSET, INDIRECT or
  INDEX in another argument), which keeps a calculated first unread: both read as on main.
- The spill-candidate scan does not know a catcher range end, so a cell reading such a spill reads 0 and a loop
  through it is not reported, as for a catcher range end at the top level on main (#1021).
- Referenced cells are calculated in the order the catcher reads them, as at the top level: a drawing cell the
  catcher reads is calculated before the range's other end.

## Verification

- A generated comparison of the old and new engine over outer choices, catchers, first arguments, fallbacks, range
  sides and sheet values: every changed answer equals the range written out, and every form outside the permit
  answers as on main.
- Unit tests of the permit in both directions, and engine tests of the reported formulas, refused argument counts
  (the formula's own cell left unread) and the refused shapes, drawing formulas among them, as on main.
