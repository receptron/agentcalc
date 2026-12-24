# fix: a choice handing a draw to a helper by name is decided once (#539)

## Problem

`evaluatesAlike` scans called names, so it misses a drawing function handed to a helper by name
(`REDUCE(1,{100},RANDBETWEEN)`). The probes that decide ahead on that check (the reference probe `alikeReferenceOf`,
the range-error read ahead, the blank-cell probe) evaluated such a choice, and its reader then evaluated it again:
INDEX, ABC.CLASS, RLE, the concentration functions, the series readers, LINEST and a LET binding drew it two to six
times, and the answer came from a later draw.

## Change

The rule states what is PERMITTED. A first version wrote the decided choice in place before every reader, and review
found it lost references, moved draws and changed range errors. This version only stops the probes:

- `handsDrawByName` (answersAlike.ts, pure) tells a draw or the clock handed over by name, by spelling.
- `handsDrawWithoutReference` (drawnChoiceText.ts, pure) adds `answersNoReference`. Every word in the text is a
  logical, or a built-in function it calls or hands over other than INDIRECT, LET and LAMBDA. A cell, a sheet, a
  defined name and a bound name are refused, so such a text can answer no reference and draws only what its words say.
- `holdsChoiceHandingDraw` (drawnChoiceText.ts, pure, one pass) and `holdsDrawnChoice` (chosenArgument.ts) tell a
  text that can answer no reference as a whole and holds a choosing call with a draw handed by name inside it. A call around the choice that names a
  cell, a sheet or a LET binding is no such text, so it keeps every probe it had.
- `alikeReferenceOf` refuses a text holding a drawn choice: no reference can come out of it, so the probe would only
  draw.
- At a range place such a text is read as a draw is, not decided ahead. Where it is the call's first draw and written
  once, it is still read ahead for its error, and the value is kept for the call's own reading (`keptDrawnChoice`), as a
  LET binding is. Anywhere else it is left to the call, as a called draw is, so every spelling is read once in written
  order.

## Scope

Everything else reads as before:

- A choice that may answer a reference keeps its reference and can still be drawn more than once. So can a failing
  decision nested in another choice, and a LET read whole as an operand (`LET(v,X,INDEX(v,1))&"|"`) (#583).
- A range argument that holds no drawn choice, such as `COUNTIF(REDUCE(…)/0,1)`, is read ahead as before.
- A lifted call reading such a choice as a scalar operand, such as `ABS(IF(REDUCE(…)>70,1,4))`, still draws it in its
  lift probe and again in the call. That is #228's operand beside a bare name.

## Tests

tests/engine/test_drawnChoiceOnce.ts covers each reader the issue names, for both branches: it answers as the chosen
branch written out, with a later RAND() taking the second draw. It also covers a choice inside another choice, and lazy
arguments and an earlier seed left to their reading. Calls around a choice that may answer a reference, a blank or an
error read as on main, and a choice at a range place is read once. `handsDrawByName`, `answersNoReference`, `isDrawnChoice` and `holdsDrawnChoice` are each tested in
both directions.
