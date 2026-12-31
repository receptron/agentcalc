# fix: a calculated-first catcher passes its caught fallback holding an error, where the formula permits (part of #991)

## Problem

On origin/main, with A1 = 1, A2 = 2, A3 = `=1/0`: `=ROWS(IFERROR(1/0,A3):A4)` answers #DIV/0! and
`=COUNT(A1:IFERROR(1/0,A3))` 0, where the written forms `=ROWS(A3:A4)` and `=COUNT(A1:A3)` answer 2. A catcher with a
plain first cell already passes such a fallback (#981) where the cell's formula permits it (`passesErrors`,
errorPassingPermit.ts); the calculated-first paths in passedReference.ts (`calculatedFallbackPassed`,
`calculatedRangeFallbackPassed`) kept main's refusal, answering the cell's error code (one cell) or nothing (a range).

## Rule (what is permitted)

- Only where `passesErrors` holds (the permit #981 applies to a plain first cell's fallback: the range is the whole
  formula or a whole argument of a plain reader held by no other call, the formula writes no other range operator beside
  a call, draws, samples, reads the clock and calls back nothing, and names nothing but built-ins, cells, numbers and
  logicals) AND the range is a whole argument of a plain reader (plainDecision.ts `endsInReaderArgument`, read into
  `passesCalculatedErrors`): neither the whole formula nor an outer choice's deciding argument. A reader answers one
  value, so passing changes no spill; where the answer would spill, a cell calculated earlier may already have read the
  area the new spill covers (round 1: B1 `=C2` read C2 blank before C1 spilled into it). The plain-first form has that
  defect on main and is left as it is.
- The first reads no cell and draws nothing: numbers and operators with only `NA` or `SQRT` (`readsAndDrawsNothing`, the
  issue's own shapes). A first reading a cell can close a loop through its own cell, which the engine calculates on a
  provisional answer that the catcher then catches, so cells depending on it draw (round 2:
  `=ROWS(IFERROR(B1/0,A1):A2)` in B1). A drawing first is calculated again on each pass of a loop back through the
  passed range (round 4: A2 `=B1`, B1 `=SUM(IFERROR(RAND()/0,A1):A2)`), so it reads as on main.
- The fallback is cells written on the formula's own sheet, naming no sheet (`OWN_SHEET_REFERENCE`): joined to the range's
  other end, a sheet-qualified fallback reads that end on its sheet too, where the range written reads both there
  (round 3: `=SUM(IFERROR(1/0,T!A1):A2)`). The plain-first form has that difference on main and is left as it is.
- There, where the call catches the first's one value, the fallback is passed unread, as the plain-cell path's `settled`
  passes it. The first is still read once, ahead, as before; a first the call does not catch answers as before.
- A fallback range still has to be one `holdsWrittenValues` admits (no formula cells), so a range of formulas holding an
  error reads as on main.
- `endsBesideOneCell` now shares its span reading (`rangeBesideOneCell`) with `endsInReaderArgument`; old and new were
  compared over generated texts, with no difference.

## Verification

- Generated differential (scratch): IFERROR / IFNA, calculated firsts (caught, uncaught, drawn),
  fallbacks of one cell, `$` cells, ranges and the formula's own cell, A3 holding errors, formulas, values, blanks and
  text, under readers, spills, brackets, choices (the catcher in their deciding argument included), LET, a sibling draw, a clock read, whole columns and sheet names.
  Every changed answer equals the formula with the fallback written in place (re-run after each narrowing); no answer that matched the written form on main stops matching.
- Tests: `test_passedReference.ts` pins both sides of `passesErrors` for both paths, read order included;
  `test_errorHoldingRangeEnd.ts` adds the issue's rows and calculated firsts to its generated check (red on main);
  `test_readerArgumentRangeEnd.ts` pins `endsInReaderArgument` both ways and the sheets of rounds 1-4 (a spill, a loop through the first, another sheet's fallback, a drawing first looped back), each as on main.

## Out of scope (rest of #991)

- An aggregate beside a draw over a fallback holding a formula (`=SUM(A1:IFERROR(1/0,A3),RAND())` with A3 `=5`), a
  first that draws or reads a cell there, a LET end, `COUNTA` and the A functions beside a draw, and a choice
  elsewhere in the formula: the aggregate path (passingRangeEnd.ts) and the formula-level rewrite need a new reading.
- A fallback range holding formulas.
