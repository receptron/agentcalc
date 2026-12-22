# Fix: TEXT writes no minus before digits that round to zero (part of #282)

## Problem

A census of every recorded Excel answer (formulon's Mac en-US, Mac ja-JP and Windows ja-JP goldens, and the IronCalc
workbooks Excel saved) on current main leaves, in the Mac ja-JP target the engine follows, only causes already decided
or out of scope (BESSEL digits, the 1904 system, XIRR digits, missing functions, iterative calculation, locale variants).
The one ordinary-input cause left is in IronCalc's TEXT workbook: a negative number whose written digits round to zero.

| formula | value | Excel | engine |
|---|---|---|---|
| `=TEXT(A7,"0")` | -1/3 | `0` | `-0` |
| `=TEXT(A17,"0.00")` | -2.7E-18 | `0.00` | `-0.00` |
| `=TEXT(A17,"0.00%")` | -2.7E-18 | `0.00%` | `-0.00%` |
| `=TEXT(A17,"#,#.00 ""Millions!""")` | -2.7E-18 | `.00 Millions!` | `-.00 Millions!` |

This is what a user meets when a balance or a difference carries a floating-point residue (`=TEXT(A1-B1,"0.00")`).

The engine writes the minus because a decision for the cell display (Excel shows -0.4 under `0` as `-0`) also reached
TEXT, which shares the formatter.

## Change

- `src/engine/roundedZeroMinus.ts` (pure): `numberMinus`, the minus a section that shows the sign writes before its
  number. Where the written digits are not all zero, or a subnormal one writes its signed digitless form, the minus is
  written. Where they are zeros only, `"kept"` (the cell display) writes it and `"dropped"` (TEXT) does not. A subnormal
  one in plain digits writes none, as before. A number written with no zero digit either (an empty `#`, an overflowed
  scaling such as `TEXT(-1E307,"0%")`) keeps main's minus in both: no recording covers it.
- `src/engine/textFormat.ts`: `formatWithPattern` takes that choice, `"kept"` by default, and reads the minus through
  `numberMinus`.
- `src/engine/functions/text.ts`: TEXT passes `"dropped"`.

A negative section (`0;(0)`) writes its own text in both, unchanged (`(0)`, as Excel saved it).

## Scope

- The cell display is unchanged: it keeps `-0`/`-0.00`.
- General, exponent and fraction forms are unchanged where their digits are not zero; a fraction of a non-subnormal
  negative that rounds to zero (`TEXT(-0.04,"# ?/?")`) now follows the same rule, with no recording either way.
- FIXED and DOLLAR have their own writers and are unchanged.
- Limit: a bare digit written in the code as text (`TEXT(-0.04,"0 1")`) is read as a written digit, so that minus
  stays; quoted (`"0"" 1"""`) it is dropped. No recording covers either spelling.

## Tests

- `tests/engine/test_roundedZeroMinus.ts`: both modes over digits that are and are not all zero, a subnormal in plain
  and in signed forms, and numbers that show no minus.
- `tests/engine/fixtures/text-rounded-zero-minus-excel.json` with `test_textRoundedZeroMinusExcel.ts`: every recorded
  format column of the rows whose value rounds to zero under some format, as Excel saved them (the kept minus of `-0.33` and
  the scientific form included).
- `tests/engine/test_textSectionDisplay.ts`: the display keeps the minus and TEXT drops it; the generated
  display-vs-TEXT check compares them with that minus aside.
- Differential: the old `formatWithPattern` beside the new one over generated values and codes. The display's answers
  are identical; TEXT's differ only by a leading minus before digits that are all zero.
