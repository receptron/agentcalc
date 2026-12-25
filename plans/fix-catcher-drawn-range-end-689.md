# fix: a catcher whose first argument draws passes its fallback reference as a range end (#689)

## Problem

`=SUM(IFERROR(RANDBETWEEN(1,1)/0,A2):A3)` answered #VALUE! where `=LET(d,RANDBETWEEN(1,1),SUM(IFERROR(d/0,A2):A3))`
answers 0. `passedReference.ts` follows an IFERROR or IFNA beside `:` only when its first argument is a plain cell.
With a calculated first argument, the blank fallback was right only through `blankChosenBy`'s probe of the whole call,
which is refused when the argument draws. The call was then read as a value, and the range failed. IFNA, either side
of `:`, and a draw handed to a helper (`REDUCE(1,{1},RANDBETWEEN)`) were affected the same way.

## Change

`fallbackPassed` reads a third permitted form: IFERROR or IFNA of two arguments whose first draws and whose second is a
plain reference. The first argument is calculated once, ahead, as `resolveChoiceRanges` already decides a drawn IF or
CHOOSE beside `:`.

- When the call catches its one value, the fallback is passed if its cells hold no error, as for a plain first cell.
- Otherwise the error the range end answers is passed in place of the call: the call's own error, else #VALUE!.
  `chosenCell` already writes an error code there for INDEX. This keeps the draw from being taken again by the call's
  own reading.

A first argument that answers alike is still left to the call's own reading. Reading it ahead too would multiply the
cost of a nest of catchers, which `test_passedReferenceReading.ts` pins (#277). That case, `SUM(IFERROR(1/0,A1):A3)`
answering #VALUE!, is filed as #712.

## Verification

- `tests/engine/test_catcherDrawnRangeEnd.ts`: the issue's rows answer as LET, with the same draws; a fallback holding
  a value passes on either side of `:`, and a nest draws once; where no reference is passed, the call draws once and
  answers the range end's error. Each fails on main.
- `test_passedReference.ts`: the new form's unit cases. `test_passedReferenceReading.ts` now permits a drawn first
  argument among the texts evaluated.
- Old-vs-new run over generated catchers beside `:` (first argument alike or drawing, fallback a cell, range, blank,
  error, other sheet or missing sheet, under several readers): every formula that changed has a first argument that
  draws, and sampled changes answer as the same catcher with a plain first cell or as IF does.
