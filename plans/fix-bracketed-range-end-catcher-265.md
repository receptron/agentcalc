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

- `READ_AS_REFERENCE` and `ANSWERING_POSITION` list IFERROR and IFNA of two arguments, either of which may answer, so
  their chains drop brackets exactly where IF's do.
- `resolvedAt` refuses only a LET in a bracketed formula. With the bracket reading now shared, the formula an IFERROR
  or IFNA reaches this reader in is the one its IF spelling reaches it in, and IF's rewrite there is the existing one.
- LET stays out of both: a formula binding names is left out of the bracket reading (`bindsNames`), so its
  reference written in would still leave the brackets round one operand (`ROWS((A1):LET(x,Sheet2!A1,B2))` would read
  one row). LET is left as on main.

The first argument's own contract (`passedReference.ts`: a plain cell) is unchanged, so a range first argument
answers as on main.

## Checked

- Tests: the formerly pinned rows now equal their IF spelling, with expected values; the bracket drop over IFERROR
  and IFNA chains; a catcher with a wrong argument count kept.
- Mutations: dropping either half of the change turns tests red.
- Generated differential against main over bracketed and sheet-qualified operands on either side, catchers caught
  and not, bracketed calls, wrappers (SUM, ROWS, COLUMNS, AREAS, COUNT, OFFSET, IFERROR, an intersection) and another
  bracketed chain elsewhere in the formula: every changed row equals its IF spelling, the IF spellings are unchanged,
  and the only rows still differing from the IF spelling have a range first argument (outside the passing contract).
