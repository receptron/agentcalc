# fix: a call operand's reference keeps its sheet in a range chain (#265)

## Problem

`=IF(INDEX('My Sheet'!C5:A1,1,1),19,'My Sheet'!$D1:INDEX(B2:D4,1,1)%)` answered a spill of `My Sheet`'s cells where the
bracketed form and the chain alone are `#VALUE!`. When a function call holds a call operand that answers a reference
(`INDEX`, `LET`, a choosing call), `referencedOperands` (`answeredReferences.ts`) writes the operand as that reference
before the call is read. It spliced the bare reference (`B2`) into the text, so in a chain naming another sheet
(`'My Sheet'!$D1:B2`) the reference took that sheet instead of its own.

## Change

`referencedOperands` joins the reference through `joinedOnSheets` (`rangeOperandBrackets.ts`), as `resolveIndexRanges`,
`resolvedAt` and the evaluator's call-operand path already do: in a chain naming a sheet the reference is written on its
own sheet, the formula's when it names none; elsewhere the text is spliced as before.

## Left in #265's scope, checked

A name or a call in brackets beside the intersection space (`(x) A1`, `@(A1) B1`, `(INDEX(…)) A2:C2`) answers as its bare
form already. A defined name is not read as an intersection operand in either form; filed as #568.

## Verification

- `tests/engine/test_referencedOperandSheet.ts`: the status row bracketed and bare, chains of two sheets, chains on one
  sheet, and every chain of a grid of starts × call operands × tails inside `IF` with a deciding call against the chain
  alone. Red on main's source.
- Differential (scratch harness, two seeds): generated formulas with call operands in range chains, main vs branch.
  Every answer that moved is now `#VALUE!` and stands in a chain of two sheets.
