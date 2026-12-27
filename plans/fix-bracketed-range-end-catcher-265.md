# fix: IFERROR and IFNA beside a bracketed range operand answer as their IF spelling (part of #265)

## Problem

In a formula naming a sheet, a bracketed operand beside `:` keeps its brackets (`(Sheet2!A1):B2` leaves B2 on the
formula's own sheet). Two rules then set IFERROR and IFNA apart from IF, CHOOSE, IFS and SWITCH:

- `rangeOperandBrackets.ts` reads a chain of two plain operands, one a call naming a sheet, as written (dropping the
  brackets of its other operand) only for the calls in `READ_AS_REFERENCE`, which left out IFERROR, IFNA and LET;
- `choiceRanges.ts` `resolvedAt` refused to write in the reference of an IFERROR, IFNA or LET from a formula holding
  any bracketed range operand, since the brackets would stay round one operand and read as one row.

So `=SUM((B2):IFNA(A11,Sheet2!A1))` was #VALUE! where `=SUM((B2):IF(TRUE,A11,Sheet2!A1))` is the sum of B2:A11,
`=SUM((Sheet2!A1):IFERROR(Sheet2!B2,0))` #VALUE! where its IF spelling sums Sheet2!A1:B2, and
`=ROWS(A1:B5 (A1):IFERROR(B2,Sheet2!A1))` #VALUE! where its IF spelling is 5.

## Fix

- `READ_AS_REFERENCE` and `ANSWERING_POSITION` (rangeOperandBrackets.ts) list IFERROR and IFNA of two arguments, either
  of which may answer, so a plain two-operand chain with one drops the bracketed operand's brackets as IF's does.
- `resolvedAt` (choiceRanges.ts) keeps refusing an IFERROR, IFNA or LET in a formula still holding a bracketed range
  operand. Where the brackets stay (a spaced or nested fallback, an intersection, a sheet-qualified bracketed operand,
  a LAMBDA invocation beside `:`), writing the catcher's cell in would read the grouped operand as one cell, a silent
  wrong row count; #VALUE! as on main is kept there.
- LET stays out of both, as on main.

The first argument's own contract (`passedReference.ts`: a plain cell) is unchanged, so a range first argument
answers as on main.

## Checked

- Tests: rows whose brackets drop answer the range (and match their constant IF spelling); rows whose brackets stay
  answer as on main; the bracket drop over IFERROR and IFNA chains, including an argument holding `:` in answering
  position; a catcher with a wrong argument count kept.
- Mutations: dropping the `READ_AS_REFERENCE` or the `ANSWERING_POSITION` entries turns tests red.
- Generated differential against main, each formula beside the same chain with the brackets removed and the catcher
  replaced by the argument it chooses, over bracketed and sheet-qualified operands, spaced and nested fallbacks, an
  intersection, a LAMBDA invocation, and wrappers: every changed row equals that bracket-free form.
- Main's IF spellings in a kept-bracket chain answer silent wrong counts (`ROWS(A1:B5 (A1):IF(TRUE,B2,Sheet2!A1))`,
  `ROWS((A1):IF(ISNA(B2),Sheet2!A1,B2))`); left to #265.
