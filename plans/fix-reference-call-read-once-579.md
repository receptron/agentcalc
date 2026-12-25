# fix: a reference call handed over as its reference is found once for both probes (part of #579)

## Problem

A function's argument, or an array operand, that is a call answering a reference (`INDEX`, a choosing call) is handed
over as that reference (`argumentsAsReferences`, `referencedOperands` in `answeredReferences.ts`). Finding it ran the
call's arguments once in the blank-cell probe (`blankChosenBy`) and again in the reference probe (`chosenReferenceBy`),
so `=SUM(INDEX(A1:A2,MAX(1)))` called MAX once per probe, and a failing pick (`INDEX(A1:A2,MAX(3))`) once per probe and
again in the function's own reading.

## Change

`referenceAnsweredBy` makes one finder (`foundOnce`) and hands it to both probes. It keeps a text's reference only when
the text answers alike when calculated again (`answersAlikeReadAhead`: no draw, no clock, no workbook function, and none
handed to a helper by name); any other text is found each time, as before, so the order of its draws is unchanged. A
call reading the current year implicitly (`DATEPARSE` or `DATEVALUE` of a yearless date) is kept from its first read, where
main read the clock again in the second probe; across a New Year the two probes could decide from different years.

Round 1 of the review also handed a failed pick's error code to the function in place of the call. That changed
answers (a lifted INDEX lost its shape, SLOPE and the other pair readers took another error, a spaced name took
`#REF!` for `#NAME?`), so it was dropped: a failing pick is still calculated again by the function.

## Verification

- `tests/engine/test_referenceCallReadOnce.ts`: MAX is called once for a pick inside the range across SUM, LEN, `+`,
  `&`, COUNT, ISERROR, TEXTJOIN and SUMIF, once for the probes of a pick outside it (each reader's own reading pinned
  beside it), and a pick handing a draw to a helper by name is found each time. Reverting `foundOnce`, or its
  alike check, turns tests red.
- Old-vs-new differential over generated formulas (readers, pair readers and draws beside the call × reference and
  choosing calls that pick, fail, lift, draw, hand draws by name, use spaced names, name missing or other sheets, or
  take wrong argument counts, beside blank, error and text cells): no answer differs.

## Left open (#579)

- Error precedence: the probes read the cells the call's deciding arguments read, ahead of the function's earlier
  arguments, so `=TEXTJOIN(NA(),FALSE,INDEX(A1:A2,A4))` in A4 is the own-cell loop's `#REF!` where
  `=TEXTJOIN(NA(),FALSE,A4)` is `#N/A`; `IF(A4,A1,A2)` there does the same. The loop is recorded by the read itself,
  so leaving it to the function needs a probe whose reads do not count.
- A failing pick is calculated again by the function, and some readers (LEN, ISERROR, SUMIF) read the call more than
  once themselves.
- A pick of a blank cell calculates the call once more for its own checks (`blankChosenBy`); a choice whose decision
  fails without an error code (`CHOOSE(MAX(3),A1,A2)`), an XLOOKUP that finds nothing, a choice whose untaken branch
  is a blank cell (`IF(MAX(1),A1,B1)` with B1 empty), a pick inside a choice (`IF(TRUE,INDEX(A1:A2,MAX(1)),A2)`) and a
  LET binding the pick are still calculated again; a pick handing a draw or a workbook function to a helper by name is
  found once per probe.
