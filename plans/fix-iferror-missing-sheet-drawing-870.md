# fix: IFERROR catches a missing sheet's #REF! in a cell that draws, samples or binds a name (#870)

## Finding

#858 let IFERROR catch a missing sheet's `#REF!` only in a cell that writes no draw, sampler, `LET` or `LAMBDA`, and
keeps what it reads. Elsewhere the emptiness probes that run before IFERROR evaluates (blankChoice.ts `mayAnswerBlank`
through cellEmptiness.ts, the evaluator's operator path through `blankChosenBy`, the probe inside a `LET` body) still
throw for the missing sheet, so `=SUM(IFERROR(Missing!A1,1),RAND())` and `=IFERROR(Missing!A1,1)+RAND()` answered
`#REF!` without drawing. Held decisions and the lifted INDEX / MATCH read-ahead also refuse a formula naming a missing
sheet, so catching in the probes alone would read draws in another order (the #858 rounds).

## Decision

The owner chose the broad oracle (issue comment): every missing-sheet reference written anywhere in IFERROR's first
argument reads as a cell holding that reference, i.e. a filled cell answering `#REF!`. This changes answers where
IFERROR already returned a fallback: `IFERROR(COUNT(Missing!A1),7)` counts no number, `ROW` reads the row, `ISREF` is
TRUE.

## Change

Every reader gets what the oracle gives it, so they agree by construction:

- `missingSheetShadows.ts`: before a sheet is calculated, the workbook gains one private shadow sheet per missing sheet
  whose cells a cell's formula catches, after the user's sheets; the sheet calculated is read even when the list
  given leaves it out. A 3-D span runs over the workbook's own tabs, never a shadow. Overlapping caught rectangles are
  filled and checked through prefix sums (`gridRectangles.ts`), each cell once. Each caught cell holds its own
  reference (`=Missing!A1`, written plainly), so it is filled and answers `#REF!`; a cell only an uncaught reference
  names stays blank. Shadows are known by the names the calculation built, never by spelling: a workbook whose sheet
  names, formulas, defined names or pivots write the shadows' mark character gets none, and INDIRECT text writing it answers
  `#REF!`. A reported error names the missing sheet, never its shadow. A
  workbook whose formulas never write IFERROR, or catch no missing sheet, gets none and is calculated as given.
- `caughtMissingReferences.ts`: in a cell's formula as written, before names and tables are written in, a reference
  inside IFERROR's first argument is rewritten onto the shadow only in the permitted shape: one missing sheet's cell or
  rectangle, the second end naming no sheet or the same one, standing as a whole operand (an operator, bracket or comma
  on each side, `@` allowed before it), and standing in no operand a reference operator joins: the reference, bracket,
  call (a call of a call's result included) or prefixed operand on either side of a `:`, or of a space between two
  operands, is left whole as written (`rangeJoinedTokens.ts`). A missing sheet named longer than Excel allows gets no
  shadow. Anything else is left as written, so a reference that may be one end of a longer one answers as
  before. References elsewhere, including the same cell outside the catch, stay as written. A table's column is read
  past whole, escapes included.
- `calculator.ts`: the rewrite runs before Excel's reading, the hold veto and the evaluator, and the rewritten text
  is the evaluator's root formula. The Database computed-criteria path rewrites each record's shifted formula the same
  way (`shadowReading` on the context) when no record's shift moves a caught cell.
- `workbook-info.ts`, `cell-info.ts`: a shadow is not counted by `SHEETS()` or `INFO("numfile")` and has no number:
  `SHEET`, `SHEETS` and `CELL` of a reference on one answer `#REF!` (caught by the same IFERROR).

## Left out

- A missing reference bound outside IFERROR and reaching it through a `LET` / `LAMBDA` name, and IFERROR called
  through an alias (`LET(f,IFERROR,…)`): the reference is not written in the catch, so the cell answers as before. A
  formula that names IFERROR other than as a call is left whole, so a rebound name is never rewritten.
- Whatever the permitted shape leaves out answers as before: whole columns and rows, 3-D spans and ranges whose ends
  name different sheets, other workbooks (bracketed, quoted or not), trimmed ranges (`A1:.A2`), a range repeating a
  sheet named like a cell (`Q1!A1:Q1!B2`), a reference beside `#` or a space, and `INDIRECT`.
- A missing reference reached through a defined name: names are written in after the rewrite, and the shadows are
  built from the cells' formulas alone.
- A missing sheet whose shadow would take the shadows together past `MAX_SHADOW_CELLS` (each counted from A1 to its
  farthest caught cell) or past `MAX_SHADOW_SHEETS` shadows; the sheets first caught are kept, since every opened sheet
  reads every sheet again. A rectangle caught again is built once.
- A computed Database criterion whose records' shift moves a caught cell: the shifted cell may lie past the shadow's
  cells, so the criterion is read as written for every record.
- Reading around a caught cell (`OFFSET`) reaches the cells other caught references fill on the same shadow, a
  workbook-wide oracle sheet, not the cells of one formula alone.
- IFNA does not catch `#REF!`, so nothing changes for it.
- #858's plumbing (`untoldCatchScope.ts`) stays as it is; a caught reference now reaches it already on the shadow.

## Verification

- `tests/engine/test_caughtMissingReferences.ts`: the rewrite and the shadow builder in both directions.
- `tests/engine/test_blankChoiceMissingSheet.ts`: the issue's rows; readers × catch shapes × draws compared with the
  same formula on a sheet whose cell holds `=Missing!A1`; Database criteria, charts, samplers and bound names the same
  way; sheet counts unchanged.
- Pins in `test_indexAreaReadOnce.ts`, `test_drawnDecisionHeld.ts`, `test_indexRangeEndDrawnChoice.ts` and
  `test_failedReferenceReadOnce.ts` that held the old `#REF!` now hold the oracle's answers.
- Differential (scratch harness, not committed) over generated formulas with each missing reference marked caught or
  not, run with two draw scripts: every caught formula answers and draws as main does for its oracle formula, and every
  formula without a caught reference answers and draws as on main.
