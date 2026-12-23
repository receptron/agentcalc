# Fix: a missing-sheet operand's #REF! depends on its side (#434)

## Problem

Since #112 a call answers `#REF!` for a direct reference to a missing sheet it always reads, even behind an earlier
argument's error. Operators still answered the first error in turn, and only where that error was found before the
reference was read: `=Missing!B1+NA()` and `=1/0+Missing!B1` were `#REF!`, `=NA()+Missing!B1` and `=NA()&Missing!B1`
`#N/A`. `ADD` and `EQ` disagreed with `+` and `=`, though docs/functions.md says they answer alike.

## Decision (Codex consult, recorded on the issue)

Option A: a reference to a missing sheet written as an operand (outside every call's brackets) is `#REF!` on either
side. A written `#REF!` and a cell holding an error stay ordinary left-first errors; a reference inside a call is that
call's to answer (#112's rule), so lazily read branches keep their answer.

## Change

- `src/engine/missingSheetOperands.ts`: `missingSheetOperand(expr, sheetNames)` (pure), the first reference outside
  every call's brackets that names a missing sheet.
- `src/engine/operandOutcomes.ts`: `failureAt`, where every operand failure picks the formula's error, answers that
  reference's `#REF!` ahead of the left-first order.
- `docs/functions.md`, `docs/ChangeLog.md`.

## Tests

`tests/engine/test_missingSheetOperands.ts`: the pure function both ways; the issue's rows, every operator, ADD/EQ,
brackets, negation, groups, LET and element-by-element; written `#REF!`, an error cell, calls and IFERROR keep their
answer; a seeded generator of operator chains checks `#REF!` wherever the missing sheet stands, and that a call around
it answers as a written `#REF!` does.
