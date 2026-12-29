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
  whose cells a cell formula or a defined name catches, after the user's sheets. Each caught cell holds its own
  reference (`=Missing!A1`, written plainly), so it is filled and answers `#REF!`; a cell only an uncaught reference
  names stays blank. Shadows are known by the names the calculation built, never by spelling: a workbook whose sheet
  names or formulas write the shadows' mark character gets none, and INDIRECT text writing it answers `#REF!`. A
  workbook whose formulas never write IFERROR, or catch no missing sheet, gets none and is calculated as given.
- `caughtMissingReferences.ts`: in a cell's formula, with names and tables written in, each reference to one missing
  sheet's cell or rectangle inside IFERROR's first argument is rewritten onto the shadow. References elsewhere,
  including the same cell outside the catch, stay as written.
- `calculator.ts`: the rewrite runs before Excel's reading, the hold veto and the evaluator, and the rewritten text
  is the evaluator's root formula. The Database computed-criteria path rewrites each record's shifted formula the same
  way (`shadowReading` on the context) when no record's shift moves a caught cell.
- `workbook-info.ts`, `cell-info.ts`: a shadow is not counted by `SHEETS()` or `INFO("numfile")` and has no number:
  `SHEET`, `SHEETS` and `CELL` of a reference on one answer `#REF!` (caught by the same IFERROR).

## Left out

- A missing reference bound outside IFERROR and reaching it through a `LET` / `LAMBDA` name, and IFERROR called
  through an alias (`LET(f,IFERROR,…)`): the reference is not written in the catch, so the cell answers as before. A
  formula that names IFERROR other than as a call is left whole, so a rebound name is never rewritten.
- Whole columns and rows, 3-D spans and ranges whose ends name different sheets, other workbooks (bracketed, quoted
  or not), `INDIRECT`, and a missing sheet whose caught cells reach past the build cap (`MAX_SHADOW_CELLS`, counted
  from A1): as before.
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
