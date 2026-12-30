# fix: a range ending at a catcher with a calculated first argument reads as the range written (part of #991)

## Problem

On origin/main, with A1 = 1, A2 = 2, A3 = 7: `=SUM(A1:IFERROR(1/0,A3),RAND())` answers `#VALUE!` where
`=SUM(A1:A3,RAND())` answers a number. Beside a draw the whole formula is not rewritten ahead (`readsCallAhead` refuses
a formula whose other text draws), so the aggregate reads the argument itself. `argumentValues`
(functions/statistical.ts) sees a range chain with a call for an end, neither a cell reference nor a table, and
evaluates it as one value: the piece resolves to `A1:A3`, read as one value, `#VALUE!`.

## Rule (what is permitted)

- `passingRangeEnd.ts` `readsCatcherChain`: an aggregate argument that is one range chain whose ends are written cells
  or IFERROR / IFNA of two arguments, where each first is numbers and operators with perhaps `NA` and `SQRT` (it reads
  no cell and draws nothing), each second a plain reference whose cells hold written values (no formula is read), and
  the cell's own formula holds the argument and calls only `SUM`, `MAX`, `MIN`, `AVERAGE`, `COUNT`, the
  catchers, `NA`, `SQRT` and `RAND`, its other words all cells (no choice or reference call is scheduled around it).
  Resolving such a catcher in or out of its turn calculates nothing that could answer differently.
- Only an argument written directly in the aggregate: a branch a choice inside it picked is read as before, the choice
  having been decided by reading its arguments as before.
- For such an argument `argumentValues` resolves its catchers (`resolveChoiceRanges` on the piece, as evaluating it
  did) and reads a sole reference it resolves to as that reference's cells; any other resolution is evaluated as the
  rewritten text, so nothing is calculated twice.

## Verification

- Generated differential (scratch, regenerated from the corpus generators): aggregates, catchers, caught and uncaught
  first arguments, drawn firsts, fallbacks, two- and three-end chains, siblings before and after, A3 holding a number,
  an error, a blank or text. Every answer that changed from main equals the formula with the reference written in place
  (draws included); the remaining differences from the written form are the same on main.
- `tests/engine/test_catcherCalculatedRangeEnd.ts` pins the rule, and that a drawing first keeps main's answer, which
  matches the `LET` form where a choice after it draws.

## Out of scope (rest of #991)

- A first argument that draws or reads a cell: the formula-level rewrite decides choices written after the catcher
  first, and a cell read can calculate a volatile formula out of the order the written range reads it.
- A fallback holding a formula or an error (an error still passes the error): a piece read as one value
  (`(A1:IFERROR(1/0,A3))`, a spill) would lose the error main answers there.
- `COUNTA` and the other A functions, which count a range's filled cells from its text (`countFilledCells`).
- A `LET` end, a bracketed chain or a chain inside a calculation, and any formula calling a choice, a reference call
  or another function beside the catcher.
