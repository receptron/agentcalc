# fix: OFFSET of a drawing calculation answers its error in its turn (part of #616)

## Problem

`=OFFSET(RAND()/0,0,0)` answered `#VALUE!` without drawing, where `=OFFSET(ABS(0.4)/0,0,0)` answers `#DIV/0!`. OFFSET's
reference calls are resolved in the text before a formula is evaluated (`resolveReferenceCalls`), and its base is read
there only when it answers alike; a base that draws named no reference, so the call was written as `#VALUE!`.

## Fix

The fix is limited, on purpose, to the cell formulas `permittedOffsetFormula.ts` lists, written with no name standing
for other text: the OFFSET call alone (or nested in OFFSET), or ROWS, COLUMNS, COUNTBLANK, ISREF, COUNTIF, SUMIF or
AVERAGEIF written as the whole formula, unbracketed, with that call first and every other argument a written value or
one cell, the formula unspaced at either end. Its base calls only draws and plain arithmetic (RAND, RANDBETWEEN,
RANDARRAY, NA, ABS, SQRT, LN, EXP, INT, SIGN, POWER, MOD, ROUND), is written in ASCII outside its string literals, names no cell, sheet or defined
name (a cell in the base leaves it unchanged from main), and writes no range or array; its moves are written values or cells. Both
the cell's written formula and the formula as evaluated (after names, tables and intersections are rewritten) must be
permitted. Review found that a wrapper, another draw, a range, a second computed argument, a lookup
checking its options first or a deciding base each bring a reading order of their own; the list says what is
permitted, so every other formula reads such an OFFSET exactly as main does.

In a permitted formula (`drawingOffsetBase.ts`, scoped per cell formula in `sheetEvaluation.ts`), a base that is a
drawn table (`drawnTable.ts`: it draws and can answer no reference):

- **The text rewrite** leaves the OFFSET as written (an OFFSET whose base is such an OFFSET too).
- **The call's own turn** (OFFSET's handler, and the reader) evaluates the base once: its error, else `#VALUE!`.
- **A call's range places before a later error** read it first, as they read a drawn table (`isDrawingOffsetCall`
  beside `isDrawnTable` in the evaluator's deferred reading).

## Tests

`tests/engine/test_offsetDrawingBaseError.ts`: permitted formulas against the drawless form with their draw counts;
formulas outside the list against main's answers and draws; `isPermittedOffsetFormula` in both directions.

## Left open

Every formula outside the list, which reads as main does, among them: a wrapper (`SUM(O)`, `IFERROR(O+1,RAND())`,
`NA()+O`), an earlier error (`SUM(NA(),O)`: #817), a nested reader (`SUM(SUMIF(O,1,#REF!))`) or drawing criterion
(#698, #704), a later drawing reference call (#704), an array criterion (#628), a range ending at it, a deciding base
(`OFFSET(IF(RAND()<0.5,1/0,NA()),0,0)`), a drawing or signed move (`OFFSET(RAND()/0,-1,0)`), a lookup (XLOOKUP, MATCH,
VLOOKUP, INDEX), a range among the reader's arguments, a defined name standing for the OFFSET, and the same OFFSET
written twice.
