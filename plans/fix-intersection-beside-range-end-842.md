# fix: a choosing, catcher or LET range end beside an intersection answers as the reference written in place (#842)

## Problem

With A1:A5 = 1..5, `=ROWS(A1:B2 LET(x,A2,x):A5)`, `=ROWS(A1:B2 IFERROR(A2,1):A5)`, `=ROWS(A1:LET(x,A2,x) A2:A3)` and
`=ROWS(A1:IF(TRUE,A2) A2:A3)` read the range alone, and `=SUM(A1:B2 LET(x,A2,x):A5)` answered `#ERROR!`. The load
pass (`calculator.ts` `readAsExcel` → `referenceIntersections.ts` `withIntersectionsWritten`) writes only intersections
of written references; an operand that is a call is left as written. `choiceRanges.ts` later replaces the range-ending
call by the cell it passes, but nothing writes the intersection that the replacement makes, so the evaluator reads the
space between the two references as it does not mean.

## Target

The formula with the passed cell written in place, as Excel reads it: `:` binds tighter than the intersection space,
so `A1:B2 IF(TRUE,A2):A5` is `A1:B2 ∩ A2:A5`.

## Rule (what is permitted)

After `resolveChoiceRanges` has replaced at least one call, the intersections of written references in its result are
written (`endIntersections.ts` `withEndIntersectionsWritten`, the load pass's writer reused), only while the cell's own
formula is evaluated, and only where that formula, as written in the sheet (decided once on it, before whole columns
and rows are bounded to the data and before unions or `SINGLE` are rewritten), permits it (`mayWriteEndIntersections`):

- it is written only of letters, digits, `$`, brackets, commas, `:`, spaces and comparisons: no arithmetic, joining,
  text, sheet, array, `@`, `#` or trim range;
- every call is a choosing call (`IF`, `IFS`, `CHOOSE` indexed by a written number, `SWITCH`, `IFERROR`, `IFNA`, `LET`),
  `AND`, `OR`, `NOT` or a plain reader (`SUM`, `ROWS`, `COLUMNS`, `COUNT`, `COUNTA`, `AVERAGE`, `MIN`, `MAX`, `PRODUCT`)
  with its name touching its bracket, so the write adds no draw, callback or second read (a cell's text coerced to a
  date reads the year once, as it does written in place); any other function's name, alone
  or before a spaced bracket (`IF (TRUE,A2)`, which `choiceRanges.ts` also resolves), refuses;
- every other word (a run of letters, digits and `$`) is a written number, an A1-style cell (its `$` anchors only where
  a cell takes them), a logical, or a name a `LET` binds (every name each `LET` binds valid, as `LET` itself checks), written where it is bound or read after its value inside that
  `LET`; before a spaced bracket only a cell no function is named as (so `1foo`, `$CHOOSE(`, `TRUE ()`, `LOG10 (`, a
  name read before its binding or outside its `LET`, and an R1C1 cell refuse);
- it holds no whole row or column, checked on the written text whatever its letters may name (the evaluator sees those
  bounded to the data, which an intersection must not), and no bracket that only groups beside `:` (the writer does not
  reduce a grouped range end before the intersection around it, for written references too: #1007).

The write is then kept only where it leaves no intersection unwritten (no space left between two operands): an
operand that is no written reference — a union, a call that is no range end, an error the load pass wrote
(`#NULL!`, `#NAME?`) on either side —
leaves the chain partly reduced, which reads as before rather than as a wrong partial answer.

This rule was narrowed in review round 1 from an enumeration of refused characters to the permitted alphabet above,
after the third finding on it (whole lines, calls rewritten away before the check, clock-dependent coercion). Round 2
tightened names to A1-style cells and scoped LET names, whole lines to the written text, calls to touching brackets,
and replaced the load-error check by the unwritten-intersection check; round 4 checked every word, not only names.

## Left out (reads as on main)

- Anything outside the rule above, among it `+`/`-`/`&` anywhere in the formula, `@`, defined names, `LAMBDA`,
  helpers, `INDEX`, `TAKE`, `OFFSET`, `SINGLE`, `SUMPRODUCT`, draws and the clock, R1C1 cells, whole columns and rows,
  spaced calls, a grouped range end, and a chain the write leaves partly reduced (`A1:B2 A3:B5 IF(TRUE,A2):A5` and
  `(A1,A2) IF(TRUE,A2):A5 A3:A4` stay 4 rather than `#NULL!`).
- A range end in a piece read on its own (inside a choosing or `LET` call), which carries no cell formula.
- A range end the evaluator does not pass on main (a bracketed catcher with a calculated first argument, a name), and
  an intersection whose operand is a call that is no range end (`A1:B2 IF(TRUE,A2:A5)`, `A1:B2 OFFSET(...)`).

Hence "Part of #842".

## Verification

- `tests/engine/test_endIntersections.ts`: the issue's rows and more shapes against their written forms, the refused
  forms pinned to main's answers, and a seeded generated check (written-in-place property over choosing calls,
  catchers, LETs, operands, shapes and readers).
- `tests/engine/test_endIntersectionsRule.ts`: the permission in both directions and the writer's guards.
- Old-vs-new over generated formulas (a throwaway harness beside main): every changed answer equals the written-in-place form; every formula
  that changed is a permitted one.
