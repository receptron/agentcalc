# fix: a call operand's reference keeps its sheet in a range chain (part of #265)

## Problem

`=IF(INDEX('My Sheet'!C5:A1,1,1),19,'My Sheet'!$D1:INDEX(B2:D4,1,1)%)` answered a spill of `My Sheet`'s cells where the
bracketed form and the chain alone are `#VALUE!`. When a function call holds a call operand that answers a reference
(`INDEX`, `LET`, a choosing call), `referencedOperands` (`answeredReferences.ts`) writes the operand as that reference
before the call is read. It spliced the bare reference (`B2`) into the text, so in a chain naming another sheet
(`'My Sheet'!$D1:B2`) the reference took that sheet instead of its own.

## Change

`referencedOperands` joins the reference through `joinedOnSheets` (`rangeOperandBrackets.ts`), as `resolveIndexRanges`,
`resolvedAt` and the evaluator's call-operand path already do: in a chain naming a sheet the reference is written on its
own sheet, the formula's when it names none; elsewhere the text is spliced as before. The join is tried only where a
range operator stands beside the operand (across spaces and grouping brackets), so a long formula of such operands is
not scanned once per operand.

## Left in #265

A defined name beside the intersection space still answers differently with and without redundant brackets
(`=SUM(x (B1:B3))` is `#REF!`, `=SUM((x) (B1:B3))` and `=SUM(x B1:B3)` 7; `=SUM(x INDEX(A1:B2,2,2))` is `#ERROR!`,
`=SUM(x (INDEX(A1:B2,2,2)))` `#REF!`). The intersection rewrite runs before names are written in, so a name is no area
operand there; that is #568's subject, and #265 stays open for these pairs. Calls and references in brackets beside the
space answer as their bare forms.

## Verification

- `tests/engine/test_referencedOperandSheet.ts`: the status row bracketed and bare, chains of two sheets, chains on one
  sheet, and every chain of a grid of starts × call operands × tails inside `IF` with a deciding call against the chain
  alone. Red on main's source.
- Differential (scratch harness, two seeds): generated formulas with call operands in range chains, main vs branch.
  Every answer that moved is now `#VALUE!` and stands in a chain of two sheets.
