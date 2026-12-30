# fix: a plain LET range end passes its reference unread (#982)

## Problem

A1 `=ROWS(LET(x,B1,x):B2)`, B1 `=A1*0+1`: both cells answer `#REF!` (a loop), where `=ROWS(B1:B2)` and
`=ROWS(IF(TRUE,B1):B2)` answer 2 and leave B1 its own value. `passedReference.ts` `letPassed` calculates the LET and its
reference to compare them (`answersAgree`); calculating B1 reaches A1, the cell being calculated.

## Rule (what is permitted)

A LET that `plainLetReference` reads (every bound value and the calculation a plain reference or a name bound to one)
passes that reference without reading anything, where the cell's own formula as written:

- is in ASCII (outside it a LET name may upper-case to a cell or another name, so LET reads it otherwise than its text);
- draws, samples and reads the clock nowhere, calls only built-ins other than database functions and writes no name it
  does not call but references, logicals and LET-bound names (`answersAlikeEachTime`);
- uses no defined name and calls no LAMBDA or helper that calls back (`callsBack`).

This is `isPlainCellFormula` (split out of #995's `cellFormulaReadsChains`, same checks) plus the ASCII test, decided
once per evaluator context. Everything else reads as on main: a LET deciding a choice (`letReference`), a LET with a
bracketed or calculated binding, and every formula outside the list.

## Catchers

`IFNA(B1,A2)` / `IFERROR(B1,A2)` beside `:` must read B1 to decide whether it is caught; their IF spelling
`IF(ISNA(B1),A2,B1)` loops on main the same way. They are left as they are, and a test pins that they answer as their
IF spelling.

## Consequence

A plain LET naming a cell that holds an error (or a number past the doubles) now passes the reference, as the written
reference does; main read the error. This overlaps #841 (PR #981) for plain LETs only; catchers are untouched.

## Verification

- Old vs new over generated plain LET range ends beside value, blank, error and A1-depending cells and several readers:
  every changed answer equals the formula with the reference written in place; formulas drawing, reading the clock,
  calling LAMBDA/MAP/BYROW, a database function, or holding non-ASCII text answer as on main.
- The split of `cellFormulaReadsChains` compared with the old body over generated formula texts.
- `tests/engine/test_letRangeEndUnread.ts`: issue rows, the excluded forms, catchers vs IF spelling, a seeded
  comparison with the written reference.
