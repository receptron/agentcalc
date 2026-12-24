# fix: a call operand's reference keeps its sheet in a range chain (part of #265)

## Problem

`=IF(INDEX('My Sheet'!C5:A1,1,1),19,'My Sheet'!$D1:INDEX(B2:D4,1,1)%)` answered a spill of `My Sheet`'s cells where the
bracketed form and the chain alone are `#VALUE!`. When a function call holds a call operand that answers a reference
(`INDEX`, `LET`, a choosing call), `referencedOperands` (`answeredReferences.ts`) writes the operand as that reference
before the call is read. It spliced the bare reference (`B2`) into the text, so in a chain naming another sheet
(`'My Sheet'!$D1:B2`) the reference took that sheet instead of its own.

## Change

`referencedOperands` joins the reference through `joinedOnSheets` (`rangeOperandBrackets.ts`), as `resolveIndexRanges`,
`resolvedAt` and the evaluator's call-operand path already do, writing it on its own sheet (the formula's when it names
none). What is permitted: only an operand of a range chain that holds a reference written on a sheet (`Sheet2!A1:…`,
`(Sheet2!A1):…`), as `sheetedChainOperandSpans` finds them once per formula (no `!`, no parse). Every other operand is
spliced as before, a chain whose sheet is named only inside a call operand (`INDEX(B2,1):IFNA(B2,Sheet2!B2)`) included.

## Left in #265

A defined name beside the intersection space still answers differently with and without redundant brackets
(`=SUM(x (B1:B3))` is `#REF!`, `=SUM((x) (B1:B3))` and `=SUM(x B1:B3)` 7; `=SUM(x INDEX(A1:B2,2,2))` is `#ERROR!`,
`=SUM(x (INDEX(A1:B2,2,2)))` `#REF!`). The intersection rewrite runs before names are written in, so a name is no area
operand there; that is #568's subject, and #265 stays open for these pairs. Single calls and references in brackets
beside the space answer as their bare forms.

Also left, the same before and after this change (found in review): a grouped intersection of three
(`=SUM(A1 A1:B2 A1)` is 1, `=SUM((A1 A1:B2) A1)` `#ERROR!`), and redundant brackets around an end of a chain holding
a call (`=Sheet2!A1:LET(y,Sheet2!B2,y)` vs `=(Sheet2!A1):LET(y,Sheet2!B2,y)`; `IF(FALSE,Sheet2!B2,A1):B2` vs
`IF(FALSE,Sheet2!B2,A1):(B2)`).

## Verification

- `tests/engine/test_referencedOperandSheet.ts`: the status row bracketed and bare, chains of two sheets, chains on one
  sheet, catcher operands, long runs of spaces and brackets, and every chain of a grid of starts × call operands × tails inside `IF` with a deciding call against the chain
  alone. Red on main's source.
- Differential (scratch harness, two seeds): generated formulas with call operands in range chains, main vs branch. In
  that sample every answer that moved is now `#VALUE!` and stands in a chain of two sheets.
- A chain whose sheet is named only inside a catcher (`IFNA`, `IFERROR`) beside `INDEX`, `LET` or `INDIRECT`, both
  orders, answers as on main; a run of spaces or brackets before an operand is read without failing.
