# fix: a line break in a formula reads as a space (#501)

## Goal

A formula broken over lines (Alt+Enter in Excel's formula bar, or a formula an LLM writes over several lines)
overflowed the stack inside a call (`#ERROR!`) and turned the cell into text outside one. Excel reads a line break as
whitespace.

## Changes

- `src/engine/lineBreaks.ts` (pure): `lineBreaksAsSpaces`, each CR LF, CR or LF outside a text literal, a quoted
  sheet name or a closed bracket read as one space. A bracket is kept whole (`closingBracket`, escapes respected)
  because a table column's header may hold a line break. An unclosed `[` keeps the rest as written, as an unclosed
  quote does, so the scan stays linear. A break between two references reads as a space, which the engine takes as
  the intersection; the file grammar lists a line break as whitespace, so that reading is the engine's choice.
- `calculator.ts`: a cell's formula body goes through it before anything else reads it. The cell keeps its text as
  written (the errors list and the download show it).
- `definedNames.ts`: a defined name's formula body goes through it too.
- `sheetSpills.ts` (spill planning) and `formulaRefs.ts` (`extractCellReferences`) read the formula through it before
  closing a range's colon spaces, so a range broken at its colon is one range there too.
- `evaluator.ts`: the whole-call pattern matches across a line break, which a text literal or quoted sheet name keeps.
- `tests/engine/test_formulaLineBreaks.ts`: the issue's formulas, text literals keeping their breaks, a defined name,
  the intersection of two references, the rule both ways, and spaced formulas written with line breaks answering as
  with spaces over generated choices.

## Left out

- Formula text from other sources (none reach the calculation without passing through a cell or a defined name).
