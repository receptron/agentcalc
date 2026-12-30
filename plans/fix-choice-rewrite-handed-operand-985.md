# fix: a choice rewritten before it is taken element by element keeps its decision's operand (#985)

## Problem

With A1 = 1, A2 blank, A3 = 3, `=SUM(IFERROR(SORT(SEQUENCE(2,1,RAND())),INDEX(A1,1)))` drew twice and answered
differently from `=LET(b,IFERROR(SORT(SEQUENCE(2,1,RAND())),INDEX(A1,1)),SUM(b))`, which draws once; with the sibling
written `A1` it draws once. `=SUM(IF(SORT(SEQUENCE(2,1,RAND())),TAKE(A1:A3,1),2))` drew twice as well, and so did the
same choices over IFNA, IF, IFS, CHOOSE and SWITCH with a sibling `INDEX`, `TAKE`, `OFFSET` or `XLOOKUP` answering a
reference.

The reader decides the choice (`handingChosenOf`, chosenArgument.ts), which calculates the drawing operand and keeps it
for the choice's calculation element by element (decidingOperands.ts, #279), keyed by the choice as written, the
operand's place in it and its text. The evaluator then rewrites the choice before calculating it (evaluator.ts
`referencedOperands`: `INDEX(A1,1)` read as `A1`), and two things calculated the operand again:

1. `carryReadAheadThroughRewrite` renames what was kept with `rekeyedCall` (rewrittenCallKeys.ts), which renamed only
   the call's own place keys and the catcher key. The decision's key still named the choice as written, so
   `takeHandedOperands` looked under the rewritten text and missed.
2. For IF, IFS, CHOOSE and SWITCH, the rewritten call is read afresh (`namedReading`), where
   `evaluatedWithDecisionsHeld` (decisionsHeld.ts) holds its drawn decision once more: it calculates the decider again
   ahead of the call, though the call's decision has been taken and its operand kept. The formula as written was not held
   (a `TAKE` there keeps the cell-level hold away), so the choice was decided by the reader instead.

## Change

Both in the existing hand-off, no second mechanism.

- `rekeyedCall` renames a decision's key too. PERMITTED only where the key's choice is this call as written, argument
  for argument, the rewrite keeps the call's name and count of arguments, and the kept operand lies wholly in one
  argument the rewrite left exactly as written, its text found at its place; it is renamed to the rewritten call, its
  place moved with that argument (rewrittenChoicePlace.ts `placeAfterRewrite`, pure). Any other key is left as it is,
  so it is missed and calculated again as before.
- The key's spelling lives in one place (choiceKey.ts: `choiceKey`, `choiceKeyParts`), used by the decision and by the
  renaming.
- `evaluatedWithDecisionsHeld` holds no decision of a formula that is the choice the current read-ahead scope reads
  while a decision of it still keeps an operand not yet taken (decidingOperands.ts `keepsHandedOperands`): the choice is
  decided, and its calculation element by element takes the operand.

## Scope

- Left as before: a choice whose deciding operand's own argument is rewritten (`IF(SORT(RAND())>INDEX(A1,1),1,2)`), and
  an operand inside a larger argument or read after something else (#896's left-out readers). Answers that differ from
  LET without a second draw, such as `ISREF` over a choice picking a blank cell through `INDEX`, or a choice ending a
  range, are other issues.
- A drawing sibling (`INDEX(A1:A3,RANDBETWEEN(1,3))`, `IF(RAND()>0.5,1,2)`) keeps main's draws.

## Verification

- `tests/engine/test_choiceRewriteHandsOnce.ts`: the issue's rows draw once and answer as LET; drawing operands ×
  rewritten siblings × choices × readers answer and draw as the same choice bound by LET. Reverting either change alone
  fails both tests.
- `tests/engine/test_rewrittenChoicePlace.ts`: `placeAfterRewrite` and `choiceKeyParts` in both directions.
- `tests/engine/test_readAheadValues.ts`: `rekeyedCall` renames a decision's key and leaves every other.
- `tests/engine/test_decidingOperandsReadOnce.ts`: two cases pinned main's double draw (`AGGREGATE(14,4,A1:A4,IF(RANDARRAY(1,A2)<0.2,INDEX(A1:A4,A1),2))`, `SINGLE(IF(TRUE,IF(RANDARRAY(1,A2)<0.2,A1,A2:A3),0))`); each now asserts the LET form's answer and one draw.
- Differential against origin/main over a generated corpus (operands × siblings × choices × readers, each beside its LET
  form): every formula whose answer or draws changed now equals its LET form and draws strictly fewer; no LET form
  changed.
