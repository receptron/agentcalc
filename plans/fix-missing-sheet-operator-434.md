# Fix: a missing-sheet operand's #REF! depends on its side (#434)

## Problem

Since #112 a call answers `#REF!` for a direct reference to a missing sheet it always reads, even behind an earlier
argument's error. Operators still answered the first error in turn, and only where that error was found before the
reference was read: `=Missing!B1+NA()` and `=1/0+Missing!B1` were `#REF!`, `=NA()+Missing!B1` and `=NA()&Missing!B1`
`#N/A`. `ADD` and `EQ` disagreed with `+` and `=`, though docs/functions.md says they answer alike.

## Decision (Codex consult, recorded on the issue)

Option A: a reference to a missing sheet that is an operand is `#REF!` on either side; a written `#REF!` and a cell
holding an error stay ordinary left-first errors.

## Scope: what is permitted, not what is excluded

Two review rounds found the rule leaking wherever the evaluator rewrites text (INDIRECT, LAMBDA, defined names, escaped
quotes, element-by-element evaluation) or where an operator other than an arithmetic one binds the reference (`:`,
unions, array constants). So the rule is stated by what counts, and everything else fails closed to the old answer:

- the cell's formula as written, before any rewriting;
- split at its operators outside every bracket and brace;
- an operand that, its outer brackets stripped, is nothing but a reference as Excel writes one — one sheet named once,
  a cell, range, column or row on the grid, no spaces — on a sheet the workbook lacks. A formula holding a structured
  reference or another workbook's reference (a `[` outside a text literal) is not weighed at all; an operand counts only at the start or
  after a token that ends a value (a name, number, text, error, closing bracket or percent), its signs passed over. Anything else fails closed: an end of `:` or `:.`, the operand of `@`, and an operand after a
  spill reference (`D!A1#`), a dangling `D!` or `?`. 3-D spans, other workbooks' sheets, off-grid names and equivalent spellings (`Missing!A1 : A1`, `Missing!A1:Missing!A1`) fail closed.

An operator expression inside a call's argument, a LET or LAMBDA body, or a bracketed group with more in it keeps the
first error in turn (`=ROUND(NA()+Missing!B1,0)` is `#N/A`): #492.

## Change

- `src/engine/missingSheetOperands.ts`: `missingSheetOperand(written, sheetNames)` (pure) and
  `answeredAheadOfMissingOperand`, which turns the cell's error, thrown or answered, or each error of a table, into that
  reference's `#REF!`. A failure that is no formula error (a call with too many arguments) is left as it is.
- `src/engine/calculator.ts`: the cell's evaluation goes through that check.
- `docs/functions.md`, `docs/ChangeLog.md`.

## Tests

`tests/engine/test_missingSheetOperands.ts`: the pure function and the wrapper both ways; the issue's rows, every
operator, ADD/EQ, brackets, signs, array operands, an unknown name, whole columns and rows, escaped quotes; the forms
that keep their answer; a seeded generator of operator chains.
