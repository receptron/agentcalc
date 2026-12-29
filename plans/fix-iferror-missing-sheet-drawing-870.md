# fix: IFERROR over a missing sheet's cell in a cell that draws, in one narrow shape (#870)

## Finding

`=SUM(IFERROR(Missing!A1,1))` answers 1 (#847), but `=SUM(IFERROR(Missing!A1,1),RAND())` and
`=IFERROR(Missing!A1,1)+RAND()` answered `#REF!` without drawing. A cell that names a sheet the workbook lacks is
refused ahead (`missingSheetOperand`, the held-decision veto, the lifted read-ahead), and #847 catches only in a cell
that draws nothing.

## Owner decision

An earlier version of this PR handled every drawing shape through private shadow sheets. Review kept finding other
spellings that reached the shadows or showed their names in errors, so the owner chose a narrow fix: handle only the
shapes that can be handled with certainty, and leave every other formula as on main.

## Change

- `src/engine/caughtMissingCells.ts` (pure): `withCaughtMissingCellsAsErrors` reads IFERROR's first argument as
  `#REF!` when that argument is exactly one cell on a sheet the workbook lacks. IFERROR over a cell holding `#REF!`
  answers its fallback, so the call answers as before. The formula is read so only as a whole, and only when it is
  written from these pieces alone:
  - number literals, cells of its own sheet (`A1`, `$B$2`) and `+ - * / ^`;
  - brackets opening a call, or grouping after an operator, comma, bracket or the start; commas between a call's
    arguments; spaces beside an operator, bracket, comma or the formula's edge. So nothing invokes (`SUM(1)(2)`),
    intersects (`A1 B1`) or unites (`(A1,B1)`) a value;
  - calls of `SUM` and `RAND`, spelled in ASCII letters, with no number or name run into a name (`1SUM`);
  - caught IFERROR calls. Each is written `IFERROR(` with no space, and its whole first argument is one cell in A1
    form on a missing sheet with an unbracketed prefix that is quoted, or bare only where the engine's sheet writer leaves the name bare (`R1C1!` and `TRUE!` read as something else). Each stands as a value: at the top of the formula,
    or as an argument of a `SUM` that itself stands so.
- Why so few pieces: main reads a `#REF!` literal apart from a cell holding it wherever it tells a missing sheet. That
  includes held draws (any choosing call, LET, XLOOKUP's read-ahead), range ends, reference arguments (`SUMIF`),
  array constants and the formula's own text (`FORMULATEXT`). Each was a counterexample in review or in the
  differential, so the shape admits no piece that could meet one.
- Pieces are checked for kind and place, not for a well-formed expression: a malformed one (`()`) is read too, and answers as over a cell holding the `#REF!` (matches the oracle).
- Only the evaluated source changes. The cell keeps its formula as written, so `FORMULATEXT` in another cell reads it
  as written, as in Excel. The oracle (the same formula reading each caught cell through a sheet whose cell holds the
  missing reference) is taken with that stored text and the other cells' inputs fixed.
- `calculator.ts` `cellForms`: the formula is read so before anything else, and only when names and tables leave it
  as written.

## Left out

- Every other formula, as on main. That includes every other function, comparison and `&`, text, arrays, ranges,
  other sheets' cells, defined names, a range or 3-D first argument, an IFERROR inside another call or in another
  IFERROR, a spaced call `IFERROR (…)`, a sheet named like a cell (`XFE1!A1`), and a cell written with leading zeros
  (`A01`). IFNA does not catch `#REF!`.

## Verification

- `tests/engine/test_caughtMissingCells.ts`: the permitted shape, each shape left out, malformed text, and a
  generated property (only IFERROR's missing cells change, into `#REF!`; nothing at a range end or beside a decider;
  reading the answer again changes nothing).
- `tests/engine/test_blankChoiceMissingSheet.ts`: the issue's rows, formulas in the shape answering and drawing as the
  same formula with the cell read through a sheet whose A1 holds that reference, and the review's counterexamples
  answering `#REF!` as before. Of main's pins, `=SUM(IFERROR(Missing!A1,1),RAND())` moves to the new rows, and in
  `test_letDrawnRangeError.ts` so does `IFERROR(Missing!A1,2) `.
- Differential against main over generated formulas (IFERROR at the top and in SUM, with draws, deciders, range ends,
  `SUMIF`, `OFFSET`, intersections, LET, LAMBDA, spaced calls, quoted and anchored cells), with scripted draws: every
  answer that changed equals that oracle's answer and draw count, and every other formula's whole result is the same
  as main's.
