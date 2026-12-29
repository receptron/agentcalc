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
  answers its fallback, so the call answers as before. The formula is read so only as a whole, and only in this
  shape:
  - every IFERROR in it is such a call, written `IFERROR(` with no space;
  - each such call stands as a value: at the top of the formula with only value operators (`+ - * / ^ & = < >`), `,`
    or the formula's ends beside it, or as an argument of a `SUM` that itself stands so. A range, intersection,
    percent or spill operator reads an error literal differently from a cell holding it, and so does a call that
    takes a reference (`SUMIF`);
  - every missing sheet the formula names is in such a cell;
  - it names no `IF`, `IFS`, `CHOOSE`, `SWITCH` or `IFNA`. A `#REF!` literal counts as naming a missing sheet, so it
    keeps a drawn decision from being held, where the cell holding `#REF!` would hold it;
  - it holds no `[` and its brackets pair.
- `calculator.ts` `cellForms`: the formula is read so before anything else, and only when names and tables leave it
  as written (a defined name such as `MyDraw` keeps the formula as before).

## Left out

- Every other shape, as on main: a range or 3-D first argument, an IFERROR inside another call (other than SUM) or a
  choosing call, a range end, a formula beside a deciding call, another catch or another missing sheet, a defined
  name, IFNA (which does not catch `#REF!`), and a spaced call `IFERROR (…)`.
- A database call's computed criteria reads its criteria cell's formula again as written, so it reads that formula as
  on main, while the criteria cell itself answers in the new way.

## Verification

- `tests/engine/test_caughtMissingCells.ts`: the permitted shape, each shape left out, malformed text, and a
  generated property (only IFERROR's missing cells change, into `#REF!`; nothing at a range end or beside a decider;
  reading the answer again changes nothing).
- `tests/engine/test_blankChoiceMissingSheet.ts`, `test_letDrawnRangeError.ts`: the rows main pinned as `#REF!` that
  are now in the shape answer and draw as the same formula with the cell read through a sheet whose A1 holds that
  reference; the rest are pinned as before.
- Differential against main over generated formulas (IFERROR at the top and in SUM, with draws, deciders, range ends,
  `SUMIF`, `OFFSET`, intersections, LET, LAMBDA, spaced calls, quoted and anchored cells), with scripted draws: every
  answer that changed equals that oracle's answer and draw count, and every other formula's whole result is the same
  as main's.
