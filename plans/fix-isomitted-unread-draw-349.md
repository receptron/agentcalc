# fix: nothing inside ISOMITTED is calculated ahead (part of #349)

## Problem

ISOMITTED reads only its argument's text, yet the evaluator's passes that read a formula ahead (reference calls,
choosing calls at a range end, unions spread through a choice, arguments read as references, array operands) reached
inside it. A draw there was taken for nothing and shifted every later draw.

## Fix

Three earlier forms failed review: holding the argument back pass by pass (one more pass reached it each round, and a
held choice changed how the passes read the rest of the formula); writing the whole call as FALSE (a literal FALSE is
not a calculated one to COUNT, AVERAGE or OR); and deciding per argument which names a binding could replace (a LET can
shadow a built-in, and range and sheet separators hide names). The rule now rests on where the omitted parameter can
come from (`src/engine/isOmittedAnswered.ts`, first step of `evaluateNamed`):

- The omitted parameter is written only by a LAMBDA's binding. A formula with no LET or LAMBDA call (nor the engine's
  `LET.`/`LAMBDA.` forms, `LAMBDA.OMITTED` included), found at a name start in literal-blanked text, holds none and
  can come to hold none; defined-name LAMBDAs are written in before this step.
- In such a formula, each ISOMITTED written as a call (ASCII case, at a name start, not after `$`, its bracket right
  after it) and given exactly one non-empty argument has that argument replaced by `0`. Argument counts and bracket
  pairs come from one pass over the formula.
- The rule is applied to each text `evaluateNamed` is handed, not to the cell's formula as a whole. A text that still
  binds a name is left as it is. Whether a given ISOMITTED is reached by a text free of bindings depends on how the
  evaluator splits the formula: a sibling evaluated on its own may be (`ISOMITTED(OFFSET(A1,RAND(),0))+LET(x,2,x)` loses
  the draw), and a body whose names are written in by `LET.VALUE` is not (`LET(x,1,ISOMITTED(OFFSET(A1,RAND()*x,0)))`
  keeps it, as on main).
- The binding guard reads the text upper-cased as the marker reader does (`LAMBDA.OMıTTED` from a defined name counts),
  and takes the space the binder accepts before the bracket (`LAMBDA (a,[b],…)` handed to MAP binds `b` later).
- The call stays, so it answers FALSE, as before, to whatever reads it.

Answers that change: an argument that reads the formula's own cell is FALSE (main's ahead reading made it a circular
`#REF!`, though `ISOMITTED(A13)` in A13 was already FALSE); and the evaluator's passes after the rewrite read the rest
of the formula as with a plain argument in ISOMITTED (main read a choosing call written only inside it as the
formula's, which broke a used FILTER or XLOOKUP fallback range, the #349 defect, and reordered sibling draws). Steps
on the whole cell before `evaluateNamed`, such as the drawing XLOOKUP fallback's, still see the written argument.

## Scope

Part of #349 only. XLOOKUP's if_not_found and FILTER's if_empty need the consumer to resolve a used fallback once in its
own turn, kept across the evaluator's retries; the design consult on the issue records why holding them back alone
breaks used references.

## Verification

- Old and new over generated formulas (ISOMITTED spellings, names, the omitted parameter, references, unions, choices,
  reference calls, arrays, errors, empty and extra arguments, local functions, bindings of the name ISOMITTED, inside
  wrappers that coerce, count or join, LAMBDA, MAP and LET) and the written lists of every review round: no draw
  differs where nothing is inside ISOMITTED, and answers differ only in the two kinds above.
- `tests/engine/test_isOmittedUnreadDraw.ts` (red on main; parents pinned to main's values) and
  `tests/engine/test_isOmittedAnswered.ts` (both directions, and generated formulas checked against the exact text
  expected, and left alone inside a LET).
