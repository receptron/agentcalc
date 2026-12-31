# Read a draw-free cell formula as a LET body is (#979, #1011)

## Problem

A call lifted over a one-cell array argument spills its whole answer when written directly, but answers one cell in its
LET form and in Excel: `=SEQUENCE(SORT(0.8)*2+1)` spills 1, 2 where `=LET(h,SORT(0.8),SEQUENCE(h*2+1))` answers 1, and
`=INDEX(SEQUENCE({2}),SEQUENCE({2}))` spills 1, 2 where `=LET(x,1,INDEX(SEQUENCE({2}),SEQUENCE({2})))` answers 1.

A LET body is read with `keepsOneCellTable` (`evaluatorContext.ts`), so a one-cell array stays an array and the call over
it is lifted (`arrayEvaluation.ts`). A cell formula is not. #999 decided which arguments to lift from the formula's text
and failed after 19 rounds; this plan reads the whole cell formula as a LET body is instead, so no argument is matched
by text.

## Rule (PERMITTED, failing closed)

A cell formula is read keeping one-cell tables only when all of these hold; any other formula reads as on main:

1. As written and as evaluated, it calls only built-in functions, none drawing, sampling or reading the clock
   (`evaluatesAlike`, `oneCellLiftFormula.ts` `keepsCellOneCellTable`). So a drawing formula, a workbook function and a
   database criterion's replay (evaluated through another path) read as on main.
2. If that read took an expression over one-cell arrays element by element only because the shape was kept
   (`oneCellLifts.ts`, noted at the single place in `arrayEvaluation.ts` where the kept shape decides it), and it
   failed or answered an error, the cell is read again as on main and that answer stands (`keptCellValue`). An error
   answer is where the two readings disagree on a choice both can defend: main reports an error the kept read leaves
   as a value (`=MATCH({2},{1;3},"x")`), and `=VLOOKUP(2,{1;3},SEQUENCE(1)/0,FALSE)` is #N/A on main and #DIV/0! kept.
3. A read that took no such expression answers as it is: no second read.

Both reads are made in `evaluateAnswer`'s own frame (`sheetEvaluation.ts`); what was in it before moved to
`formulaReading`, which returns before the formula is evaluated, so a chain of cells holds no more frames or stack per
cell.

## What changes

- The issue's table, #1011's shapes, `=SEQUENCE({2})` and `=SEQUENCE(INDEX(A3:A3,{0}))` answer one cell, as their LET
  forms do.
- A whole-answer reader still gets the whole answer (`=ROWS(SEQUENCE({3}))` is 3), an argument not lifted is unchanged
  (`=IF(TRUE,SEQUENCE({2}))` spills), and the owner's Excel fixture `=MAX(SEQUENCE(TAKE(SEQUENCE({2},1,2),2)))` stays 1.
- Three read-once pins now count two readings: the cell is read again after a lift answered an error. Each reading still
  calculates the operand once, and the answers and reports are main's. A formula holding a draw is never read twice.

## Not changed

- An aggregate's argument (`=SUM(SEQUENCE({2}))` is 3, Excel 1; `=AVERAGE(SEQUENCE(5,1,2+{5}))`) is read through the
  range readers, which keep no one-cell table in the LET form either (`=LET(x,1,SUM(SEQUENCE({2})))` is 3). Left for
  #979.
- A drawing formula (`=SEQUENCE(RANDARRAY(1)*2+1)`) reads as on main; #1003.
- A formula whose kept read answers an error answers as on main, even where its LET form answers that error.

## Verification

- The full suite; the read-once pins moved as above.
- An old-vs-new comparison over generated formulas (operands: values, one-cell and wider arrays, ranges, drawing calls;
  calls and operators nested): every changed answer equals the formula's `LET(x,1,…)` form on main, no formula holding a
  draw changed, and no report changed where the answer did not. The generator and that property are kept in
  `test_oneCellArrayArgumentLift.ts` (`ONE_CELL_LIFT_SEED`).
- Chained-cell capacity measured under `--jitless` against main for the plain, LET and nested-call readings.
- Mutations: no draw check, no error fallback, no lift check on either path; each turns a test red.
