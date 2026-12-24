# fix: a bracketed reference is an intersection operand (part of #265)

## Problem

`=A2 A1:A3` answers the overlap, but `=(A2) A1:A3`, `=SUM((A1:B2) (B1:B3))` and `=B2 (A1:C3)` were `#ERROR!`, and inside a
function some read the operands as a list instead (`=ROWS((B2) $A$1:B2)` was 2). `withIntersectionsWritten` wrote only
bare reference runs, and nothing earlier drops brackets around a reference alone.

## Change

`referenceIntersections.ts`: a reference run is taken with every pair of brackets around it (spaces inside allowed) that
only groups, and chains are built over these operands, at least one space between two; the chain is written as its
overlap, brackets gone, replacing the bare chains inside it. A chain inside square brackets (a table's column label) or right after a
workbook's `]` is left to the bare pass. Only a chain whose every operand writes an area is written
so; any other chain is left to main's reading of its bare runs (`(1) $A$1:B2 B1` stays `(1) B1`, as on main). A `(` does not
only group when a `)` stands right before it (an invocation), when the pair is itself invoked (`(A1)(B1)`), or when a word
stands before it with no space between, or across spaces but naming a registered function (`SUM (A1)`; the calculator
passes `functionRegistry.hasFunction`; without it, every such word is taken for a call's name).

## Left in #265

- A name or a call in brackets beside the intersection space (`(x) A1`, `@(A1) B1`): the bare forms are refused or read
  differently already.
- `=IF(INDEX('My Sheet'!C5:A1,1,1),19,'My Sheet'!$D1:INDEX(B2:D4,1,1)%)`: the unbracketed chain inside IF answers 0 where
  the bracketed one and the chain alone are `#VALUE!`; a range-chain question, not a bracket one.

## Verification

- Generated chains in `test_referenceIntersectionsGenerated.ts` answer the cell-by-cell overlap with each reference in up
  to three grouping pairs.
- Differential (scratch harness, two seeds): bracketed chains against their bare form, and random token soups against
  main. No bare form changed; every bracketed answer that moved now equals its bare form. Left as on main: a chain
  with a number, name or error among its operands, and one beside `@` or `%` after a call.
- An array constant holding a bracketed intersection (`{(A1) B1,2}`) answers as its bare form (`#NULL!` on main), not
  refused: refusing references in an array constant is the syntax check's, for both forms.
