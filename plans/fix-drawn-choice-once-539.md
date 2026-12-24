# fix: a choice handing a draw to a helper by name is decided once (#539)

## Problem

`evaluatesAlike` scans called names, so it misses a drawing function handed to a helper by name
(`REDUCE(1,{100},RANDBETWEEN)`). The probes that decide ahead on that check (the reference probe `alikeReferenceOf`,
the range-error read ahead, the blank-cell probe) evaluated such a choice, and its reader then evaluated it again:
INDEX, ABC.CLASS, RLE, the concentration functions, the series readers, LINEST and a LET binding drew it two to six
times, and the answer came from a later draw.

## Change

The rule is that a draw handed by name reads as the same draw called: `REDUCE(1,{100},RANDBETWEEN)` makes the same
first draw as `RANDBETWEEN(1,100)`, so a choice holding either answers alike through every reader. A first version
wrote the decided choice in place before every reader, and review found it lost references, moved draws and changed
range errors. This version only routes the handed draw to the paths a called draw already takes:

- `handsDrawByName` (answersAlike.ts, pure) tells a draw or the clock handed over by name, by spelling.
- `answersNoReference` and `holdsChoiceHandingDraw` (drawnChoiceText.ts, pure, one pass) tell a text written only in
  logicals and built-in functions (other than INDIRECT, LET and LAMBDA), with no cell, sheet or defined name, that holds
  a choosing call with a draw handed by name inside it. Such a text can answer no reference and draws only what its
  words say. A call around the choice that names a cell, a sheet or a LET binding is no such text, so it keeps every
  probe it had.
- `alikeReferenceOf` (chosenArgument.ts) refuses such a text: no reference can come out of it, so the probe would only
  draw.
- At a range place, `decidedAhead` (argumentReadAhead.ts) does not read it ahead, as it does not read a called draw.
- In computedRangeReads.ts it counts as a drawing argument (`drawsAnew`), its bare draw name is not taken for a
  callback, so it is kept for the call's own reading as a called draw is, and a kept range error is thrown at its
  range place.

## Scope

Everything else reads as before:

- A choice that may answer a reference keeps its reference and can still be drawn more than once. So can a failing
  decision nested in another choice, and a LET read whole as an operand (`LET(v,X,INDEX(v,1))&"|"`) (#583).
- A range argument that holds no drawn choice, such as `COUNTIF(REDUCE(…)/0,1)`, is read ahead as before.
- Where the called draw itself reads out of written order, the handed one now shares that order: MATCH and VLOOKUP read
  a drawing range after their later options (#596). A choice deciding on an error without drawing keeps the error
  handed, as on main, where the called form loses it (#597).
- A lifted call reading such a choice as a scalar operand, such as `ABS(IF(REDUCE(…)>70,1,4))`, still draws it in its
  lift probe and again in the call. That is #228's operand beside a bare name.

## Tests

tests/engine/test_drawnChoiceOnce.ts covers each reader the issue names, for both branches: it answers as the chosen
branch written out, with a later RAND() taking the second draw. A property test runs every reader, the criteria and
lookup readers among them, over several choosing calls and thresholds, and asserts the handed draw answers as the
same choice calling `RANDBETWEEN(1,100)`. A choice deciding on an error answers as the same choice with no draw. It
also covers a choice inside another choice, lazy arguments and an earlier seed left to their reading, and calls around
a choice that may answer a reference, a blank or an error, read as on main. `handsDrawByName`, `answersNoReference`
and `holdsDrawnChoice` are each tested in both directions.
