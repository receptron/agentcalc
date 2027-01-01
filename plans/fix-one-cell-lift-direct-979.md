# Stage 2 of #979: a cell formula lifts over a one-cell array as its LET form does

## Goal

A cell formula whose call takes a one-cell array where it takes one value answers one cell, as Excel and the formula's
`LET` form do: `=SEQUENCE({2})` answers what `=LET(x,1,SEQUENCE({2}))` answers. Matching Excel outranks chain depth.

## Rules

1. **Read once, as a LET body.** `evaluateAnswer` (sheetEvaluation.ts) evaluates the cell formula with
   `keepsOneCellTable: true` where rule 2 permits it. There is no second read, so nothing the read does (other cells
   calculated, draws, loop detection, sparklines) has to be undone: this is what stopped the earlier prototype.
2. **Permit, failing closed** (`oneCellCellFormula.ts`, `readsKeepingOneCell`). Both the written source and the text as
   evaluated must pass `answersAlikeEachTime` (alikeEachTime.ts): only built-ins as `REGISTERED_BUILT_INS` tells them
   (so no database function and no workbook function), no drawing, sampling or clock name, and no name handed by name.
   A source naming a defined name or table (`writtenSource` null) is refused. Anything refused reads as before.
3. **Error order follows the LET form.** Where two errors compete, the kept read answers the LET form's error; a lifted
   call answering an error reports nothing, as in the LET form. Each changed pin says so.
4. **Depth.** The lifted direct forms now take stage 1's one-element path. Their chain pins move down; plain chains
   (`=A2+0`, `=SUM(A2)`, `=LET(x,A2,x)`) are unchanged.

## Left for later in #979

- Formulas that draw (`=SEQUENCE(RANDARRAY(1)*2+1)`, `=SEQUENCE(ABS(RANDARRAY(1,1,2,2,TRUE)+0))`,
  `=ABS(SEQUENCE({2},1,RAND())+0)`): the drawing operand must be read once without moving main's answers and draw
  counts (issue comment on #1003's shapes), which needs its own check.
- Aggregate arguments (`=SUM(SEQUENCE({2}))` is 3, Excel 1): the LET form answers 3 too.
- Formulas naming defined names, tables, workbook functions or database functions.
