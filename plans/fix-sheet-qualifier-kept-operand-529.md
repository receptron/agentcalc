# fix: a sheet qualifier named like a function keeps an operand (#529)

## Problem

`keepsOperand` (computedRangeReads.ts) scans every whole name in an operand for a Database or chart function before
an array rewrite writes the operand's value. A sheet qualifier written bare was read as such a name, so on a sheet
named `DSUM` or `SPARKLINE` the rewrite declined: with A1:A4 = 1..4,
`=INDEX((A1:A2,A3:A4),{1,2},1,IF(RAND()<0.5,1,DSUM!A2))` drew twice and mixed areas (`[3,2]`), where `'DSUM'!A2`
drew once. `mayHandCallback` read a sheet named `LAMBDA` (`LAMBDA!A1`) as a LAMBDA call, so a one-cell call operand
beside it was calculated twice (`=ROMAN(LAMBDA!A4*125-1,RANDARRAY(1,1))`).

## Decision (Codex decision consult, posted on #529)

- Excel reads an unquoted name before `!`, or before `:` and another sheet and `!`, as a sheet; the engine already
  reads `DSUM!A1` as a reference (`test_indexAreaReadOnce.ts`) and 3-D spans (`threeDReferences.ts`).
- `keepsOperand` skips every name that a qualifier's end follows (`!`, or `:` with a bare or quoted sheet and `!`),
  checked at each name's end. All qualifiers, not only known sheets: `writableAsValue` already requires known sheets.
- `mayHandCallback` counts `LAMBDA` only when it is called.

## Verification

- `tests/engine/test_sheetQualifierKeptOperand.ts`: `keepsOperand` both ways (qualifiers alone and in 3-D spans kept;
  calls, bound names and callbacks still refused); INDEX with `DSUM!A2` and `SPARKLINE!A2` in both draw orders draws
  once; a missing sheet keeps `#REF!` without a draw; ROMAN beside `LAMBDA!A4` draws once. The kept and one-draw
  cases fail on main.
- Old against new over generated operand texts: `keepsOperand` only turns from false to true, and only for texts with
  a refused name followed by a qualifier-shaped suffix (`!`, or `:` with a sheet and `!`); a suffix that is no valid
  span (`DSUM:A1!B2`) is skipped too, and its rewrite is still refused by the known-sheet check.
