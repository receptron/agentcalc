# Fix: a missing-sheet operand's #REF! depends on its side (#434)

## Problem

Since #112 a call answers `#REF!` for a direct reference to a missing sheet it always reads, even behind an earlier
argument's error. Operators still answered the first error in turn, and only where that error was found before the
reference was read: `=Missing!B1+NA()` and `=1/0+Missing!B1` were `#REF!`, `=NA()+Missing!B1` and `=NA()&Missing!B1`
`#N/A`. `ADD` and `EQ` disagreed with `+` and `=`, though docs/functions.md says they answer alike.

## Decision (Codex consult, recorded on the issue)

Option A: a reference to a missing sheet written as an operand (outside every call's brackets) is `#REF!` on either
side. A written `#REF!` and a cell holding an error stay ordinary left-first errors; a reference inside a call, or
reached through one (`INDIRECT`, an inlined `LAMBDA`), is that call's to answer (#112's rule), so lazily read branches
keep their answer. The range operator and a union keep their own order: an end of `:` and a piece of a union are not
operands here.

## Change

- `src/engine/missingSheetOperands.ts`: `missingSheetOperand(expr, sheetNames)` (pure) reads the formula's tokens and
  finds the first sheet-qualified reference (a cell, a range, a whole column or row) outside every call's brackets (a
  `(` after a name or a `)` opens a call), not beside a `:` or `,`, on a sheet the workbook lacks.
  `answeredAheadOfMissingOperand` turns the formula's error, thrown or answered, or each error of a table, into that
  reference's `#REF!`.
- `src/engine/evaluator.ts`: `evaluateNamed` weighs the written formula (names written in, before LAMBDA inlining and
  reference calls are resolved), so every path an operand's failure takes is covered.
- `docs/functions.md`, `docs/ChangeLog.md`.

## Tests

`tests/engine/test_missingSheetOperands.ts`: the pure function and the wrapper both ways; the issue's rows, every
operator, ADD/EQ, brackets, negation, groups, LET, element-by-element, array operands, an unknown name, whole columns
and rows; written `#REF!`, an error cell, calls, INDIRECT, LAMBDA, the range operator, a union and IFERROR keep their
answer; a seeded generator of operator chains checks `#REF!` wherever the missing sheet stands, and that a call around
it answers as a written `#REF!` does.
