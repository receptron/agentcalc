# fix: a choice handing a draw to a helper by name is decided once (#539)

## Problem

`evaluatesAlike` scans called names, so it misses a drawing function handed to a helper by name
(`REDUCE(1,{100},RANDBETWEEN)`). Every probe that decides ahead on that check evaluated such a text and its reader then
evaluated it again: INDEX, ABC.CLASS, RLE, the concentration functions, the series readers, LINEST and a LET binding
each drew twice or three times.

## Change

The rule states what is PERMITTED, after a review round found the first version losing references and drawing early:

- `handsDrawByName` (answersAlike.ts, pure) tells such a text. A name a LET or LAMBDA binds there is no function's.
- `handsDrawWithoutReference` (drawnChoiceText.ts, pure) adds `answersNoReference`. The text names no cell, range,
  sheet or defined name, and calls no INDIRECT. Every word in it is a logical, a name bound in it, or a built-in
  function it calls or hands over.
- `drawnChoiceInPlace` (chosenArgument.ts): a choosing call (not LET) for which `handsDrawWithoutReference` holds is
  decided once and written as what it chose (the argument, the value, or the error deciding failed with).
- Function arguments (`argumentsAsReferences`), array operands (`referencedOperands`) and LET bindings write such a
  choice in place before anything reads it. Arguments and operands are decided left to right, and only while nothing
  before them calls anything, so every draw keeps its order (an omitted seed included). An argument the function reads
  only when needed (`readsArgumentWhenNeeded`: XLOOKUP's if_not_found, FILTER's if_empty) is left to that reading,
  along with everything after it.
- `alikeReferenceOf`, the range-error read ahead, `blankChosenBy`, `letEvaluatesAlike` and the blank-choice read ahead
  refuse a text for which `handsDrawWithoutReference` holds. No reference or blank cell can come out of such a text, so
  the probe would only draw.

## Scope

A choice that may answer a reference is read as before: it keeps its reference, and it can still be drawn more than
once. The same applies to:

- a decision deferred behind another call, as in `SUM(RAND(),IF(…,S!A1,S!B1))`;
- a deciding argument that answers a table, as in `IF(MAP(…,RANDBETWEEN)>50,1,4)`;
- a failing decision nested in another choice.

These are filed as a follow-up.

## Tests

tests/engine/test_drawnChoiceOnce.ts: each reader the issue names, both branches, answers as the chosen branch written
out with a later RAND() the second draw; a choice inside another choice; lazy arguments and an earlier seed left to
their reading; reference choices stay references; `handsDrawByName` and `answersNoReference` in both directions.
