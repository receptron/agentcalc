# fix: a line break in a formula reads as a space (#501)

## Goal

A formula broken over lines (Alt+Enter in Excel's formula bar, or a formula an LLM writes over several lines)
overflowed the stack inside a call (`#ERROR!`) and turned the cell into text outside one. Excel reads a line break as
whitespace.

## Changes

- `src/engine/lineBreaks.ts` (pure): `lineBreaksAsSpaces`, each CR LF, CR or LF outside a text literal or a quoted
  sheet name read as one space.
- `calculator.ts`: a cell's formula body goes through it before anything else reads it. The cell keeps its text as
  written (the errors list and the download show it).
- `definedNames.ts`: a defined name's formula body goes through it too.
- `tests/engine/test_formulaLineBreaks.ts`: the issue's formulas, text literals keeping their breaks, a defined name,
  the intersection of two references, the rule both ways, and spaced formulas written with line breaks answering as
  with spaces over generated choices.

## Left out

- Formula text from other sources (none reach the calculation without passing through a cell or a defined name).
