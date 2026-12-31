# fix: a drawing catcher beside ':' passes the cell its first argument picks (#989)

## Problem

On origin/main, with A1:A3 = 1, 2, 3 and RAND scripted at 0.7, `=SUM(IFERROR(IF(RAND()<0.5,1/0,A1),A1):A3)` answers
`#VALUE!` where `=LET(d,IFERROR(IF(RAND()<0.5,1/0,A1),A1),SUM(d:A3))` answers 6 with one draw, as `=SUM(A1:A3)` does.
`passedReference.ts` `calculatedFallbackPassed` reads a first argument that may answer anew as one value, without
asking whether it may answer a reference: the IF picks A1, the read turns it into 1, IFERROR does not catch 1, and the
range end answers `endErrorCode(1)`, `#VALUE!`. `IFNA(IF(RAND()<0.5,NA(),A1),A1)` does the same.

## Rule (what is permitted)

A drawing first argument of IFERROR or IFNA beside ':' is read by its picked argument only when all of these hold,
told from the text alone before anything is read:

- it is a pick: IF, IFS, CHOOSE or SWITCH given a count it takes (as registered, IFS in pairs), each of whose
  arguments is a plain cell (perhaps bracketed), a written value, text answering a value by its grammar, or a pick;
- the fallback is one plain cell (`calculatedFallbackPassed`), under the gates that already apply there
  (`readsAnewAhead`, `liftsOverTable`) and `readsValueAhead`;
- the call ends a range beside one cell in the cell's own formula as written, the range being the whole formula or a
  whole argument of a plain reader (plainDecision.ts `endsBesideOneCell`: nothing glued to it, no intersection, union
  or chain), and nothing else written in that formula draws (choiceRanges.ts `decidesPickAhead`): deciding it ahead
  then keeps every draw in its written turn, and the draw is the one main already took there.

A pick is read by deciding its deciding arguments once each, as its handler does (`choiceOutcome.ts`), and reading
the argument it picks by the same rule. A picked plain cell the call does not catch is passed as written; a caught one
falls back as before. A cell on a sheet the workbook does not have is read as its value, as before. A deciding table
is read as the value the whole call would answer.

Everything else reads exactly as on main. That covers a drawing first that is no pick (`OFFSET(…)`, a pick with a
range, `INDEX` or name arm, a `LET`), a pick beside a range fallback, in a piece of the formula, glued to an
intersection, union or chain, read by another function (`COUNTIF`), or beside another draw. These are deliberately refused even where the written-in-place form would agree.

## Verification

- Scratch differential, origin/main vs this branch, over catchers, picked and value firsts (spaced, bracketed,
  missing-sheet, own-cell, range, array, INDEX and nested arms; unknown functions, LET and nested catchers), cell, range, blank, written and missing-sheet fallbacks,
  shapes beside ':' either side, under ROWS and COUNT, beside a later draw and inside a drawing IF, with two scripts
  and four sheets. Every changed answer equals the formula with the picked reference written in place, in written
  draw order. Where the `LET` form differs, a binding that draws more than once reads as a value there; the bare
  choosing call beside ':' on main agrees with the new answer.
- After the scope was narrowed in review, every reviewer repro was run on both trees: draws agree everywhere, and
  answers differ only for an admitted pick, as the picked cell written in place.
- `tests/engine/test_catcherDrawnPick.ts` pins the issue's formulas and the pick forms through the engine with scripted
  draws; `tests/engine/test_passedReferencePick.ts` pins the rule on `directlyPassed`, its reads and what reads as before.

## Out of scope (follow-up)

- A pick beside a range fallback (`IFERROR(IF(RAND()<0.5,1/0,A1),A1:A1):A3`): main never reads a pick there, so
  admitting it adds draws where main took none, for example in a call that never reads its arguments, after a failing
  operand, or on a missing sheet.
- A pick beside another draw (`SUM(IFERROR(…):IF(RAND()<0.5,A2,A3))`, `SUM(RAND(),IFERROR(…):A3)`) or in a piece read
  after draws outside it (`IF(RAND()<2,SUM(IFERROR(…):A3),0)`): the calls after it are decided first, so deciding it
  in the written-order pass (`readsBeforeLaterChoices`) is the way in.
- A pick over LET names written in place (`LET(x,A2,SUM(IFERROR(IF(RAND(),x,A1),A1):A3))`): read as a piece, so as
  before.
- A first answering alike that picks a reference (`IFERROR(IF(A2>5,1/0,A1),A1):A3`) and a pick whose fallback is a
  written value (`IFERROR(IF(RAND()<0.5,1/0,A1),7):A3`): the `LET` form reads both as values today.
