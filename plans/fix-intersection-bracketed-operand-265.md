# fix: a bracketed reference is an intersection operand (part of #265)

## Problem

`=A2 A1:A3` answers the overlap, but `=(A2) A1:A3`, `=SUM((A1:B2) (B1:B3))` and `=B2 (A1:C3)` were `#ERROR!`, and inside a
function some read the operands as a list instead (`=ROWS((B2) $A$1:B2)` was 2). `withIntersectionsWritten` wrote only
bare reference runs, and nothing earlier drops brackets around a reference alone.

## Change

`referenceIntersections.ts`: a reference run is taken with every pair of brackets around it (spaces inside allowed) that
only groups, and chains are built over these operands; the chain is written as its overlap, brackets gone. A `(` does not
only group when a `)` stands right before it (an invocation), when the pair is itself invoked (`(A1)(B1)`), or when a word
stands before it with no space between, or across spaces but naming a registered function (`SUM (A1)`; the calculator
passes `functionRegistry.hasFunction`).

## Left in #265

- A name or a call in brackets beside the intersection space (`(x) A1`, `@(A1) B1`): the bare forms are refused or read
  differently already.
- `=IF(INDEX('My Sheet'!C5:A1,1,1),19,'My Sheet'!$D1:INDEX(B2:D4,1,1)%)`: the unbracketed chain inside IF answers 0 where
  the bracketed one and the chain alone are `#VALUE!`; a range-chain question, not a bracket one.

## Verification

- Generated chains in `test_referenceIntersectionsGenerated.ts` answer the cell-by-cell overlap with each reference in up
  to three grouping pairs.
- Differential (scratch harness): bracketed chains against their bare form, and random token soups against main; every
  answer that moved was `#ERROR!` or a list reading on main and now equals the bare form.
