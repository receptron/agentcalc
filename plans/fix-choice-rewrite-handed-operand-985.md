# fix: a choice rewritten before it is taken element by element keeps its decision's operand (part of #985)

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

- Only a table of more than one cell is handed on through either change (operandAlone.ts `isManyCellsEach`, every
  value queued under the key): a one-cell table is read again by the choice's own reading when its lift falls back, and
  a one-cell value handed on turns away the hold of a draw beside it (liftDrawHold.ts). Review rounds 1 and 2 each found
  a one-cell or mixed case on the rename and on the hold skip; the scope was narrowed rather than patched again.
- And only where nothing is read before the operand in its choice (readsNothingBefore.ts `lastUnreadPlace`, the bound
  the one-cell keep already has): what is read before may draw again and shift the draws the kept table was decided
  by. Both bounds are one predicate, operandAlone.ts `isHandedAcross`.
- One rule for both changes, stated as what is PERMITTED (operandAlone.ts `standsAlone`, pure): a kept operand stands
  alone in its argument when it is written at its place there and everything else in that argument is a number literal,
  an arithmetic or comparison operator, a bracket or a space. Nothing beside it draws or reads, so handing its value
  turns away no hold of a draw beside it (liftDrawHold.ts refuses any handed read).
- `rekeyedCall` renames a decision's key too, only where the key's choice is this call as written, argument for
  argument, the rewrite keeps the call's name and count of arguments, and the operand stands alone in one argument the
  rewrite left exactly as written; it is renamed to the rewritten call, its place moved with that argument
  (rewrittenChoicePlace.ts `placeAfterRewrite`, pure). Any other key is left as it is, so it is missed and calculated
  again as before.
- The key's spelling lives in one place (choiceKey.ts: `choiceKey`, `choiceKeyParts`), used by the decision and by the
  renaming.
- `evaluatedWithDecisionsHeld` holds nothing only where every decision it would hold in the formula is decided by the
  one operand a decision of that same formula kept and nobody has taken, standing alone in the decider
  (decisionsHeld.ts `isDecidedAlready`, operandAlone.ts `isDecidedByKept`, decidingOperands.ts `handedOperandsOf`):
  holding it would calculate that operand again. A decider with a draw beside the kept operand
  (`SEQUENCE(2)*RAND()<0.8`), or any other span, is held as before.

## Scope

- Left for #985: a one-cell table (`=SUM(IFERROR(SORT(RAND()),INDEX(A1,1)))`, `=SUM(IF(SORT(RAND()),TAKE(A1:A3,1),2))`)
  reads as on main, as does a table its choice reads anything before.
- Left as before: a choice whose deciding operand's own argument is rewritten (`IF(SORT(RAND())>INDEX(A1,1),1,2)`); an
  operand beside a draw, a reference or a name in its argument (`SEQUENCE(1)+RANDARRAY(1,A1)`,
  `RANDARRAY(1)+SORT(RAND())`: these overdraw on main with a plain sibling too); a decider drawing beside its kept operand;
  an operand read after something else (#896's left-out readers). Answers that differ from
  LET without a second draw, such as `ISREF` over a choice picking a blank cell through `INDEX`, or a choice ending a
  range, are other issues.
- A U+0000 inside a string literal of the choice leaves the key unparsed, so it is missed and drawn as on main.
- A drawing sibling (`INDEX(A1:A3,RANDBETWEEN(1,3))`, `IF(RAND()>0.5,1,2)`) keeps main's draws.

## Verification

- `tests/engine/test_choiceRewriteHandsOnce.ts`: the issue's rows draw once and answer as LET; drawing operands ×
  rewritten siblings × choices × readers answer and draw as the same choice bound by LET. Reverting either change alone
  fails both tests.
- `tests/engine/test_rewrittenChoicePlace.ts`: `placeAfterRewrite`, `standsAlone`, `isDecidedByKept` and `choiceKeyParts` in
  both directions; the review's mixed deciders and operands pinned at main's draws in `test_choiceRewriteHandsOnce.ts`.
- `tests/engine/test_readAheadValues.ts`: `rekeyedCall` renames a decision's key and leaves every other.
- `tests/engine/test_decidingOperandsReadOnce.ts`: two cases pinned main's double draw (`AGGREGATE(14,4,A1:A4,IF(RANDARRAY(1,A2)<0.2,INDEX(A1:A4,A1),2))`, `SINGLE(IF(TRUE,IF(RANDARRAY(1,A2)<0.2,A1,A2:A3),0))`); each now asserts the LET form's answer and one draw.
- Differential against origin/main over a generated corpus (operands, mixed deciders included, × siblings × choices with drawing
  arms × readers, each beside its LET form): every formula whose answer or draws changed now equals its LET form and draws strictly fewer; no LET form
  changed.
