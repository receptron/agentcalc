# fix: a range ending at a catcher with a calculated first argument reads as the range written (part of #991)

## Problem

On origin/main, with A1 = 1, A2 = 2, A3 = 7: `=SUM(A1:IFERROR(1/0,A3),RAND())` answers `#VALUE!` where
`=SUM(A1:A3,RAND())` answers a number. Beside a draw the whole formula is not rewritten ahead (`readsCallAhead` refuses
a formula whose other text draws), so the aggregate reads the argument itself. `argumentValues`
(functions/statistical.ts) sees a range chain with a call for an end, neither a cell reference nor a table, and
evaluates it as one value: the piece resolves to `A1:A3`, read as one value, `#VALUE!`.

## Rule (what is permitted)

- `passingRangeEnd.ts` `endsAtAlikeCatcher`: an aggregate argument that is one range chain whose every end is a written
  cell or an `IFERROR` / `IFNA` of two arguments whose first answers alike (`answersAlikeAhead`). Calculating such a
  first draws nothing, so reading it in the argument's turn moves no draw.
- For such an argument `argumentValues` resolves its catchers (`resolveChoiceRanges` on the piece, as evaluating it
  did) and reads a sole reference it resolves to as that reference's cells; any other resolution is evaluated as
  before, so nothing is calculated twice. Whether a catcher passes nothing is decided before its first is calculated.

## Verification

- Generated differential (scratch, regenerated from the corpus generators): aggregates, catchers, caught and uncaught
  first arguments, drawn firsts, fallbacks, two- and three-end chains, siblings before and after, A3 holding a number,
  an error, a blank or text. Every answer that changed from main equals the formula with the reference written in place
  (draws included); the remaining differences from the written form are the same on main.
- `tests/engine/test_catcherCalculatedRangeEnd.ts` pins the rule, and that a drawing first keeps main's answer, which
  matches the `LET` form where a choice after it draws.

## Out of scope (rest of #991)

- A drawing first argument: the formula-level rewrite decides choices written after the catcher first, so reading the
  catcher in its turn would take their draws (`choiceRanges.ts` ordering).
- A fallback holding an error, which still passes the error: passing it unread is right where the reference is written
  into the formula or read as cells, but a piece read as one value (`(A1:IFERROR(1/0,A3))`, a spill) would lose the
  error main answers there.
- A `LET` end, and a bracketed chain or a chain inside a calculation beside a draw.
