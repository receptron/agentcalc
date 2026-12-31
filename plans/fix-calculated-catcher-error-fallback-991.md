# fix: a calculated-first catcher passes its caught fallback holding an error, where the formula permits (part of #991)

## Problem

On origin/main, with A1 = 1, A2 = 2, A3 = `=1/0`: `=ROWS(IFERROR(1/0,A3):A4)` answers #DIV/0! and
`=COUNT(A1:IFERROR(1/0,A3))` 0, where the written forms `=ROWS(A3:A4)` and `=COUNT(A1:A3)` answer 2. A catcher with a
plain first cell already passes such a fallback (#981) where the cell's formula permits it (`passesErrors`,
errorPassingPermit.ts); the calculated-first paths in passedReference.ts (`calculatedFallbackPassed`,
`calculatedRangeFallbackPassed`) kept main's refusal, answering the cell's error code (one cell) or nothing (a range).

## Rule (what is permitted)

- Only where `passesErrors` holds: the range is the whole formula or a whole argument of a plain reader held by no other
  call, the formula writes no other range operator beside a call, draws, samples, reads the clock and calls back
  nothing, and names nothing but built-ins, cells, numbers and logicals. This is the permit #981 already applies to a
  plain first cell's fallback; nothing outside it changes.
- There, where the call catches the first's one value, the fallback is passed unread, as the plain-cell path's `settled`
  passes it. The first is still read once, ahead, as before; a first the call does not catch answers as before.
- A fallback range still has to be one `holdsWrittenValues` admits (no formula cells), so a range of formulas holding an
  error reads as on main.

## Verification

- Generated differential (scratch): IFERROR / IFNA, calculated firsts (caught, uncaught, drawn, past the doubles),
  fallbacks of one cell, `$` cells, ranges and the formula's own cell, A3 holding errors, formulas, values, blanks and
  text, under readers, spills, brackets, choices (the catcher in their deciding argument included), LET, a sibling draw, a clock read, whole columns and sheet names.
  Every changed answer equals the formula with the fallback written in place, drawing the first's draws once more than
  the written form; no answer that matched the written form on main stops matching.
- Tests: `test_passedReference.ts` pins both sides of `passesErrors` for both paths, read order included;
  `test_errorHoldingRangeEnd.ts` adds the issue's rows and calculated firsts to its generated check (red on main);
  `test_catcherDrawnRangeEnd.ts` and `test_catcherRangeFallback.ts` now expect the written form for a past-doubles fallback (main answered #NUM! or #VALUE!); `test_catcherDecidingRangeEnd.ts` expects the written form for such a catcher as an outer choice's deciding argument (#1020's permit), where main kept it unpassed.

## Out of scope (rest of #991)

- An aggregate beside a draw over a fallback holding a formula (`=SUM(A1:IFERROR(1/0,A3),RAND())` with A3 `=5`), a
  first that draws or reads a cell there, a LET end, `COUNTA` and the A functions beside a draw, and a choice
  elsewhere in the formula: the aggregate path (passingRangeEnd.ts) and the formula-level rewrite need a new reading.
- A fallback range holding formulas.
