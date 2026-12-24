# fix: a choice handing a draw to a helper by name is decided once (#539)

## Problem

`evaluatesAlike` scans called names, so it misses a drawing function handed to a helper by name
(`REDUCE(1,{100},RANDBETWEEN)`). Every probe that decides ahead on that check evaluated such a text and its reader then
evaluated it again: INDEX, ABC.CLASS, RLE, the concentration functions, the series readers, LINEST and a LET binding
each drew twice or three times.

## Change

- `handsDrawByName` (answersAlike.ts, pure) tells such a text.
- `drawnChoiceInPlace` (chosenArgument.ts): a choosing call (not LET) that hands a draw by name is decided once and
  written as what it chose (the argument, the value, or the error deciding failed with).
- Function arguments (`argumentsAsReferences`), array operands (`referencedOperands`) and LET bindings write such a
  choice in place before anything reads it. Arguments and operands are decided left to right only while nothing before
  them may still draw, so the draws keep their order. A reference choice stays a reference, as the reader reads the
  chosen reference (`ISREF(LET(x,IF(…,S!A1:A3,S!B1:B3),x))` stays TRUE).
- Every other probe refuses such a text, as it refuses a text calling a draw: `alikeReferenceOf` (unless it is a
  choosing call, which the readers above already decided), the range-error read ahead, `blankChosenBy`,
  `letEvaluatesAlike` and the blank-choice read ahead.

## Scope

A choice whose decision answers a blank, or a LET text handing a draw by name used whole as an operand, is read as a
text calling a draw is: once, its reference identity not followed.

## Tests

tests/engine/test_drawnChoiceOnce.ts: each reader the issue names, both branches, answers as the chosen branch written
out with a later RAND() the second draw; reference choices stay references; `handsDrawByName` in both directions.
