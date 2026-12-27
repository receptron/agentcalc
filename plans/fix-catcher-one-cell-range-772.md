# fix: a one-cell range deciding a choice decides once, as its cell does (#772)

## Finding

`=SUM(IFNA(A1:A1,{1,2}))` answered 2 where `=SUM(IFNA(A1,{1,2}))` answers 1. A written range counts as an array
operand whatever its size (`rangeAt`, arrayExpression.ts), so a range over one cell in a choosing call's deciding
argument lifted the call over its other arguments.

Settled under #688 with Codex: a catcher whose first argument is a one-cell reference is decided once on that
reference's value and does not lift over its fallback.

## Change

`decidingOperands` (registry.ts) leaves out a range operand over one cell of one sheet (`A1:A1`, `$A$1:$A$1`,
`S!A1:A1`; not a 3-D span) that is the whole of its deciding argument, brackets around it allowed. That one rule serves every choosing call (IF, IFERROR, IFNA, IFS, CHOOSE, SWITCH): with
no other array operand in its deciding arguments the call is decided once and answers the chosen argument whole.
`answersTable` and the elementwise functions keep reading such a range as an array operand, so only the choice's lift
moves.

## Left out

- A one-cell range inside an operation (`IF(A1:A1=1,…)`, `IFERROR(1/A1:A1,…)`) still answers an array and lifts the
  call, as on main: the generated ROW/COLUMN suite (tests/engine/rowColumnArguments.ts) reads `IF(B2:B2<>"zz",B2:B2)`
  as a value, as Excel's area operand gives an array in an operation. Only a range standing as the whole argument is a
  reference to its cell.
- A catcher over an empty cell written as a one-cell range (`=COUNTA(IFNA(A4:A4,0))` 1, where `A4` gives 0) differs on
  main already, through `soleCell` (blankChoice.ts), and is not about lifting: filed as #790.

## Verification

- A throwaway harness ran choosing calls (IFNA, IFERROR, IF, CHOOSE, SWITCH, IFS, with the range bare, in arithmetic
  and in a comparison) over one-cell ranges, several-cell ranges and cell references, beside array constants, ranges
  and values, under SUM, COUNTA, ISREF, ROWS, COLUMNS, LET and AGGREGATE, on origin/main and on this branch. Every
  changed answer has a one-cell range as a whole deciding argument and equals the answer with the range written as its
  cell, except a catcher over the empty cell under COUNTA, which is #790.
- `tests/engine/test_oneCellRangeDecider.ts` goes red on main.
