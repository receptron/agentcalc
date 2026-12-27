# fix: a bracketed 3-D span standing as an intersection operand (Part of #265)

## Problem

`spanReach.ts` follows a reference across sheets outward to say what it ends as. In brackets that are no call's own it
answered `"brackets"` (#NAME?) before asking whether the brackets were an intersection operand, so `SUM(F6
(Sheet1:Sheet2!B2))` was #NAME? where `SUM(F6 Sheet1:Sheet2!B2)` is #VALUE!: the brackets only group, and the span is
still an intersection operand, which stays a reference no reader takes.

## Decision (PR 2 for #265 in the Codex triage consult)

Stated as what is permitted: a span in brackets that are no call's own is a reference (`"reference"`, #VALUE!) where
the span itself, or the brackets widened outward through each pair that holds it alone (`groupedExtent`), has an operand
beside it across a space (the existing `intersects` test). Everything else in brackets keeps `"brackets"` (#NAME?): a
span alone in its brackets with nothing to intersect, beside an operator, in a list, or a range end. A span passed on
(`passed`) is unchanged, as is every span outside such brackets.

## Verification

- `tests/engine/test_groupedSheetSpan.ts`: the rewrite on either side and through nested brackets; for each of the
  operands the consult lists (cell, other-sheet cell, range, defined name, INDEX, IFNA, XLOOKUP, OFFSET, LET, CHOOSE, IF,
  INDIRECT, TAKE), the bracketed forms answer as the bare form; controls stay #NAME? and SUM over the span still reads
  it. These go red on main's rule.
- Differential, main against the branch over generated formulas of spans, cells, names, calls, spaced calls, brackets,
  operators, unions and LET (several seeds): every changed rewrite differs only by a bracketed span written #VALUE!
  instead of #NAME?.
