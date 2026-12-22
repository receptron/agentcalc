# FORMATNUMBER (Excel) (#36)

Microsoft's page (support.microsoft.com, "FORMATNUMBER function", Beta for Microsoft 365 Insiders):
`FORMATNUMBER(value, [number_format])` answers the number unchanged and attaches a preferred format to it.
Unlike TEXT, the answer is a number: `ISNUMBER` is TRUE and arithmetic uses it, dropping the format.

## What the page settles, and how it is met

- A number answers unchanged; text, Booleans (and errors) answer unchanged, so a range spills one answer
  per cell (the function is elementwise, like TO_DOLLARS).
- The preferred format shows only where the cell has no format of its own, or General.
- An omitted format removes the preferred format, an inner call's included (`=FORMATNUMBER(A5)` shows the number without it); `""` shows nothing.
- `#VALUE!` for a format code TEXT refuses (`refusesFormatCode`, after `withoutFills`), so both read
  codes alike; so is a code whose section for the number mixes date parts with digits (`chosenSectionMixes`).
- The format may come from a cell or any expression (`=FORMATNUMBER(B2,B3)`): it is the evaluated argument.

## Design

The format is an evaluated argument, so a display rule on the formula text (`impliedFormat.ts`) cannot
read it. Instead the handler attaches the format to the cell being calculated, the way SPARKLINE records
its chart (`sparklineCells.ts`):

- `preferredFormats.ts`: a per-sheet record, the last format attached per cell.
- `FunctionContext.attachFormat`, set by `sheetEvaluation` to the cell on top of `cellsBeingCalculated`.
- The display pass shows the recorded format only where the cell's formula is one whole FORMATNUMBER call
  (`formatNumberCall.ts`, pure), so `=FORMATNUMBER(x,"0.00")+1` shows its plain sum.
- `displayFormatOf` takes the preferred format after an explicit (non-General) cell format.

## Limits (not settled by the page; owner policy: no edge cases)

- The format does not carry through a reference or lookup (`=A5`, `INDEX`) or through TO_TEXT.
- An error `value` answers the error.
- A range of formats against a range of values shows, on every number spilled, the last format given beside a number.
- No xlsx writing: the engine only answers values and display text.

## Tests

- Pure: the whole-call check, the record, the display order, normal and abnormal inputs.
- Calculation: the page's examples through `calculateSheet`.
