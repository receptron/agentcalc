# fix: a drawing catcher beside ':' passes the cell its first argument picks (#989)

## Problem

On origin/main, with A1:A3 = 1, 2, 3 and RAND scripted at 0.7, `=SUM(IFERROR(IF(RAND()<0.5,1/0,A1),A1):A3)` answers
`#VALUE!` where `=LET(d,IFERROR(IF(RAND()<0.5,1/0,A1),A1),SUM(d:A3))` and `=SUM(A1:A3)` answer 6, one draw each.
`passedReference.ts` `calculatedFallbackPassed` reads a first argument that may answer anew as one value, without
asking whether it may answer a reference: the IF picks A1, the read turns it into 1, IFERROR does not catch 1, and the
range end answers `endErrorCode(1)`, `#VALUE!`. `IFNA(IF(RAND()<0.5,NA(),A1),A1)` and a range fallback (`A1:A1`) do
the same.

## Rule (what is permitted)

A drawing first argument of IFERROR or IFNA beside ':' is read by its picked argument only when it is a pick: IF, IFS,
CHOOSE or SWITCH, each of whose arguments is a plain cell (perhaps bracketed), a written value, text answering a value
by its grammar, or a pick. That is told from the text alone, before anything is read, under the gates that already
apply (`readsAnewAhead`, `liftsOverTable`, a range fallback holding written values and no error).

A pick is read by deciding its deciding arguments once each, as its handler does (`choiceOutcome.ts`), and reading
the argument it picks by the same rule. A picked plain cell the call does not catch is passed as written; a caught one
falls back as before. A cell on a sheet the workbook does not have is read as its value, as before. A deciding table
is read as the value the whole call would answer.

Everything else reads as on main: a drawing first that is no pick (`OFFSET(…)`, a pick with a range, `INDEX` or name
arm, a `LET`) is read as one value beside a cell fallback and passes nothing beside a range fallback, as before.

## Verification

- Scratch differential, origin/main vs this branch, over catchers, picked and value firsts (spaced, bracketed,
  missing-sheet, own-cell, range, array, INDEX and nested arms; unknown functions, LET and nested catchers), cell, range, blank, written and missing-sheet fallbacks,
  shapes beside ':' either side, under ROWS and COUNT, beside a later draw and inside a drawing IF, with two scripts
  and four sheets. Every changed answer equals the formula with the picked reference written in place, in written
  draw order. Where the `LET` form differs, a binding that draws more than once reads as a value there; the bare
  choosing call beside ':' on main agrees with the new answer.
- `tests/engine/test_catcherDrawnPick.ts` pins the issue's formulas and the pick forms through the engine with scripted
  draws; `tests/engine/test_passedReferencePick.ts` pins the rule on `directlyPassed`, its reads and what reads as before.

## Out of scope

- A first answering alike that picks a reference (`IFERROR(IF(A2>5,1/0,A1),A1):A3`) and a pick whose fallback is a
  written value (`IFERROR(IF(RAND()<0.5,1/0,A1),7):A3`): the `LET` form reads both as values today, so passing the
  reference here would split the two forms.
- A catcher beside another draw in the formula (`SUM(IFERROR(…):A3,RAND())`): not read ahead (`readsCallAhead`), the
  same for a first answering a value.
- The read-ahead pass before later drawn choices (`readsBeforeLaterChoices`), which keeps refusing a pick.
