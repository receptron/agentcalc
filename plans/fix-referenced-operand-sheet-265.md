# fix: a call operand's reference keeps its sheet in a range chain (part of #265)

## Problem

`=IF(INDEX('My Sheet'!C5:A1,1,1),19,'My Sheet'!$D1:INDEX(B2:D4,1,1)%)` answered a spill of `My Sheet`'s cells where the
bracketed form and the chain alone are `#VALUE!`. When a function call holds a call operand that answers a reference
(`INDEX`, `LET`, a choosing call), `referencedOperands` (`answeredReferences.ts`) writes the operand as that reference
before the call is read. It spliced the bare reference (`B2`) into the text, so in a chain naming another sheet
(`'My Sheet'!$D1:B2`) the reference took that sheet instead of its own.

## Change

`referencedOperands` first splices every reference it answers, recording where each one landed, then hands the text to
`withSplicedReferencesOnSheets` (`rangeOperandBrackets.ts`). That tokenises it once and, for each spliced reference
standing in a range chain with an operand written on a sheet or across sheets (`Sheet2!A1:…`, `Sheet1:Sheet2!A1:…`), in a chain that also holds a bare written end (which would take that sheet) and no call or name as a direct operand (read
later, as a catcher reads a bare reference beside it; a call or name inside a signed or grouped calculation,
`:+IFNA(1/0,0)`, does not hold the chain back, and the chain then answers as it does alone), writes the reference bracketed on its own
sheet (the formula's when it names none), then reads
those chains once with `withSheetedChainsWritten`, as `joinedOnSheets` does for the other reference splices. The chain is
judged after every splice, so a sheet named only inside a call (`INDEX(B2,1):IFNA(B2,Sheet2!B2)`, an unchosen argument)
does not count, and a chain of calls and qualified ends (`IFNA(Sheet2!A2,0):Sheet2!B2`) is left bare, as a bracket
would hide the reference from the catcher reading it; every other reference is spliced as before. A formula with no `!` is not parsed.

## Left in #265

A defined name beside the intersection space still answers differently with and without redundant brackets
(`=SUM(x (B1:B3))` is `#REF!`, `=SUM((x) (B1:B3))` and `=SUM(x B1:B3)` 7; `=SUM(x INDEX(A1:B2,2,2))` is `#ERROR!`,
`=SUM(x (INDEX(A1:B2,2,2)))` `#REF!`). The intersection rewrite runs before names are written in, so a name is no area
operand there; that is #568's subject, and #265 stays open for these pairs. In the forms the tests try, single calls and
references in brackets beside the space answer as their bare forms when no name or span of sheets stands beside them;
`=SUM(INDEX(A1:B2,2,2) Sheet1:Sheet2!B2)` (`#VALUE!`) and `(Sheet1:Sheet2!B2)` (`#NAME?`) still differ.

Also left, the same before and after this change (found in review): a grouped intersection of three
(`=SUM(A1 A1:B2 A1)` is 1, `=SUM((A1 A1:B2) A1)` `#ERROR!`), and redundant brackets around an end of a chain holding
a call (`=Sheet2!A1:LET(y,Sheet2!B2,y)` vs `=(Sheet2!A1):LET(y,Sheet2!B2,y)`; `IF(FALSE,Sheet2!B2,A1):B2` vs
`IF(FALSE,Sheet2!B2,A1):(B2)`; a span of sheets in brackets before such an end).

## Verification

- `tests/engine/test_referencedOperandSheet.ts`: the status row bracketed and bare, chains of two sheets, chains on one
  sheet, catcher operands (naming another sheet only in an unchosen argument, and spilling a chain on another sheet), spans of sheets, long runs of spaces and brackets, and every chain of a grid of starts × call operands × tails inside `IF` with a deciding call against the chain
  alone. Red on main's source.
- Differential (scratch harness, two seeds): generated formulas with call operands in range chains, main vs branch. In
  that sample every answer that moved is now `#VALUE!` and stands in a chain of two sheets.
- A chain whose sheet is named only inside a catcher (`IFNA`, `IFERROR`) beside `INDEX`, `LET` or `INDIRECT`, both
  orders, answers as on main; a run of spaces or brackets before an operand is read without failing.
