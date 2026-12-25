# fix: a choice handing a draw to a helper by name is decided once (#539)

## Problem

`evaluatesAlike` scans called names, so it misses a drawing function handed to a helper by name
(`REDUCE(1,{100},RANDBETWEEN)`). The probes that decide ahead on that check (the reference probe `alikeReferenceOf`,
the picker probe, the range-error read ahead, the blank-cell probe) evaluated such a choice, and its reader then
evaluated it again. INDEX, ABC.CLASS, RLE, the concentration functions, the series readers, LINEST and a LET binding
drew it more than once, and the answer came from a later draw.

## Change

The rule is strict parity: a choice handing a draw to a helper reads exactly as the same choice calling the draw.
`REDUCE(1,{100},RANDBETWEEN)` makes the same first draw as `RANDBETWEEN(1,100)`, so the handed form is routed to the
paths the called form already takes, with no trial read of its own.

- `handedDrawStarts` (drawnOperands.ts, pure) finds each RAND, RANDBETWEEN or RANDARRAY handed whole to a helper that
  calls it. It shares main's `isHandedToHelper` and `CALLBACK_PLACE`, the rule that already lets a handed draw be spread
  as an operand. A bare RAND or NOW standing as a value in a branch is no handed draw, so such a text keeps main's path.
- `answersNoReference` and `holdsChoiceHandingDraw` (drawnChoiceText.ts, pure, one pass) tell a text that is written
  only in logicals and built-in functions (other than INDIRECT, LET and LAMBDA), names no cell, sheet or defined name,
  and holds a choosing call with a handed draw inside it. Such a text can answer no reference and draws only what its
  words say.
- `alikeReferenceOf` and `pickedArgument` (chosenArgument.ts) refuse such a text. No reference can come out of it, so
  the probes would only draw.
- At a range place, `decidedAhead` (argumentReadAhead.ts) does not read it ahead, as it does not read a called draw.
  The error it may be is then answered where the call reads it, as #597 (PR #603) answers it for a called draw.
- In computedRangeReads.ts it counts as a drawing argument (`drawsAnew`). Its bare draw name is not taken for a
  callback, so it is kept for the call's own reading, as a called draw is.

- `withoutOneValueFolds` (oneValueFolds.ts, pure) writes each outermost REDUCE that folds RAND or RANDBETWEEN from a
  literal as the one value it answers, as Excel's REDUCE answers its accumulator. The settlement tests
  (argumentReadAhead.ts) ask whether an argument may answer a table through it, so #603 settles a handed draw as it
  settles the called one. So `SUMIF(E,1,E)` with `E = IF(REDUCE(…)>0,1/0,1)` fails with `#DIV/0!`.
  Only a text holding a reference-free choice handing a draw is read so; any other keeps the one-cell table. The cost
  of that parity: `COUNTIF(IF(TRUE,1,REDUCE(…)),1)` answers 0 and `MATCH` #N/A, as the called form does, where they
  answered 1 (a `LET` binding of the choice still answers 1).
- A cell-like built-in called (`LOG10(1)`) is a call. A range (`1:1`) is refused as a cell is.

## Scope

Everything else reads as before:

- A choice that may answer a reference keeps its reference and can still be drawn more than once. So can a failing
  decision nested in another choice, and a LET read whole as an operand (`LET(v,X,INDEX(v,1))&"|"`) (#583).
- A drawing argument that may answer a table loses an error it decides on without drawing, called or handed
  (`IF(TRUE,1/0,IF(D>0,{1;2},1))`) (#644). Settling such arguments changed shapes, blanks, reference pickers and the
  identity of a picked draw, so it is left to that issue.
- A range argument that holds no drawn choice, such as `COUNTIF(REDUCE(…)/0,1)`, is read ahead as before.
- Where the called draw itself reads out of written order, the handed one now shares that order: MATCH and VLOOKUP
  read a drawing range after their later options (#596).
- A lifted call reading such a choice as a scalar operand, such as `ABS(IF(REDUCE(…)>70,1,4))`, still draws it in its
  lift probe and again in the call. That is #228's operand beside a bare name.

## Tests

tests/engine/test_drawnChoiceOnce.ts covers each reader the issue names, for both branches. It answers as the chosen
branch written out, with a later RAND() taking the second draw. A property test runs every reader, the criteria and
lookup readers among them, over several choosing calls and thresholds, and asserts the handed draw answers as the same
choice calling `RANDBETWEEN(1,100)`. A choice deciding on an error answers as the same choice with no draw, including
where it is repeated, beside a callback or beside another error. A bare draw, clock, chart or Database call as a value
in a branch reads as on main. `handedDrawStarts`, `answersNoReference` and `holdsDrawnChoice` are each tested in both
directions.
