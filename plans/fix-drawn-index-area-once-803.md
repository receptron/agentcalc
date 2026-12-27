# fix: a cell reading one INDEX whose area is its one draw draws it once (#803)

## Finding

ROWS, ISREF, SINGLE, ROW, COLUMNS, COLUMN, CELL, FORMULATEXT, SHEET and TRIMRANGE each read their argument again in
their own scope, after the root resolution has read it once, and a reader inside another reader reads it once more.
Every reading of an INDEX whose area draws drew again, and the answer followed a later draw:
`=ROWS(A1:INDEX((A1:A2,A3:A4),{1;2},1,1+INT(RAND()*3)))` drew twice and answered `#REF!` from its second draw, and
`=SINGLE(SUM(TRIMRANGE(INDEX((A1:A2,A3:A4),{1;2},1,1+INT(2*RAND())))))` drew four times.

## Design (settled with Codex on the issue's consultation)

Rather than hand each reader's scope the value an earlier reading drew (a queue keyed by text cannot tell occurrences
apart, and each reader reads by its own path), the cell draws the area once before anything reads the formula, and is
calculated as the same formula with the area written as the value drawn (`withDrawnIndexAreaDecided`, calculator.ts).
Every reader then reads a fixed area, as the area written as a number does.

The form is permitted, not inferred (`drawnIndexArea`, pure), and checked on the formula as the cell reads it (after
`readAsExcel`, so number literals are already cut to 15 digits and `@` on a scalar is gone), only where the formula names
no defined name or table: one INDEX call, alone or as one end of a range from a cell on the grid, read through `SUM`,
`COUNTA`, `COUNT`, `SINGLE`, `ROWS`, `COLUMNS`, `ROW`, `COLUMN`, `ISREF`, `SHEET`, `FORMULATEXT`, `TRIMRANGE` with plain
modes or `CELL` with an info type, each reading it as its one argument; the INDEX picks from a bounded reference or union
of references on the grid, at positions written as whole numbers or rectangular arrays of them, and its area is a scalar
expression of a small token grammar (`callsOneDrawUnskipped`, `drawnAreaGrammar.ts`): numbers, arithmetic and comparison
operators, brackets and `RAND`, `RANDBETWEEN`, `INT`, `ABS`, `TRUNC`, `ROUND*`, `MOD`, `IF`, `CHOOSE` at their arities,
calling exactly one draw that no choice can skip; such an area draws once, or fails before its draw (`MOD(1/0,RAND())`)
and then fails alike at every reading, drawing nothing. Nothing else in such a formula draws, so the order of draws cannot
change. Every other formula is calculated as written. The area is evaluated as the cell would read it, and a formula error
it throws is written as that error.

## Changed pins

- `test_plainIndexTrimRangeDraw.ts`: SINGLE and ROWS of TRIMRANGE pinned at four draws "as before"; moved to the new
  suite at one draw.
- `test_rootLiftedIndexDraw.ts`: the `300%` and unary `+` spellings pinned at three draws; now one.
- `test_indexAreaReadOnce.ts`, `test_indexRangeEndDrawnChoice.ts`: `SUM` of a range ending at an INDEX over a union
  with scalar positions and a drawn area pinned `#VALUE!`; it now answers as the area written as the number drawn
  (part of #871, whose zero-position and drawn-position rows are still open).

## Verification

- `tests/engine/test_drawnIndexAreaOnce.ts`: the issue's rows, and a generated set of readers × references × positions
  × area spellings × draw orders, each one draw and the answer of the formula with its area written as the value the
  area alone draws; `drawnIndexArea` and `decidedLiteral` in both directions.
- A throwaway differential ran generated formulas (eligible ones and near misses: an extra draw, another reader, a
  sheet, a LET, IFERROR, an operator, spacing) on origin/main and on this branch with ordered draw scripts: every
  formula outside the permitted form answers and draws as on main.
