# fix: a range ending at a catcher with a calculated first argument reads as the range written (#991)

## Problem

On origin/main, with A1 = 1, A2 = 2:

1. `=SUM(A1:IFERROR(1/0,A3),RAND())` answers `#VALUE!` where `=SUM(A1:A3,RAND())` answers a number. Beside a draw the
   whole formula is not rewritten ahead (`readsCallAhead` refuses a formula whose other text draws), so the aggregate
   reads the argument itself. `argumentValues` (functions/statistical.ts) sees a range chain with a call for an end,
   neither a cell reference nor a table, and evaluates it as one value: the piece resolves to `A1:A3`, read as one
   value, `#VALUE!`.
2. With A3 = `=NA()` or `=1/0`, a catcher with a calculated first argument read its fallback and passed the range
   end's error instead of the reference: `=ROWS(IFERROR(1/0,A3):A4)` answers `#DIV/0!` where `=ROWS(A3:A4)` answers 2.
   Passing it while (1) stood turned `=IFNA(SUM(A1:IFERROR(1/0,A3),RAND()),99)` from 99 into `#VALUE!` (#981 round 11).

## Rule (what is permitted)

- `passingRangeEnd.ts` `endsAtPassingCall`: an aggregate argument that is one range chain whose every end is a written
  cell or an `IFERROR`, `IFNA` or `LET` call, at least one a call. Anything else (a bracketed chain, a chain inside a
  calculation, a choice end, a spaced call) reads as before.
- For such an argument `argumentValues` resolves its calls in the argument's turn (`resolveChoiceRanges` on the piece,
  as evaluating it did), again on the rewritten text while a call is still written in (a catcher kept beside a drawing
  one is resolved once that one is its cell), and reads a sole reference it ends at as that reference's cells; any
  other resolution is evaluated as before, so nothing is calculated twice.
- `passedReference.ts`: a caught calculated first argument passes its fallback unread, whatever it holds. The range
  fallback keeps #957's `holdsWrittenValues` admission.

## Verification

- Generated differential (scratch, regenerated from the corpus generator): aggregates, catchers, caught and uncaught
  first arguments, drawn firsts, fallbacks, siblings before and after, A3 holding a number, an error, a blank or text,
  inside and outside an outer `IFNA`. Every answer that changed from main equals the formula with the reference written
  in place (draws included); the remaining differences from the written form are the same on main.
- `tests/engine/test_catcherCalculatedRangeEnd.ts` pins the rule; suites that pinned main's answers for these shapes
  now compare with the written or `LET` form.

## Out of scope

- A range fallback holding formulas (`IFERROR(1/0,A3:A3)` with A3 a formula), which #957 does not admit.
- A bracketed chain or a chain inside a calculation beside a draw.
- A plain-cell or `LET` end holding an error (#841, PR #981).
