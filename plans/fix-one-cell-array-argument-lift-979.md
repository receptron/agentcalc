# A call is lifted over a one-cell array argument wherever it is read (#979)

## Problem

`=SEQUENCE(SORT(0.8)*2+1)` spilled `[1, 2]` where `=LET(h,SORT(0.8),SEQUENCE(h*2+1))` answered one cell; likewise
`=INDEX(A1:A3,SORT(0.8)<0.5)` against its LET form, and `=SEQUENCE({2})` against `=LET(h,1,SEQUENCE({2}))`. LET is
incidental: `evaluateCallOverArrays` (arrayEvaluation.ts) lifted a call over a one-cell array operand only where the
read asked for the answer's shape (`keepsOneCellTable`), which a LET body is and a cell's own formula, an aggregate's
argument and most other reads are not. Elsewhere the call fell back and read the one-cell array as its value.

## Target (Excel)

The LET form is right. Excel's recorded answers (formulon, Mac Excel 365): `=INDEX(D3:G5,{0},2)` is the one value 12,
not the column `INDEX(D3:G5,0,2)` spills, and `=INDEX(D3:G5,2,{0})` is 21. Microsoft Tech Community reports
`=AVERAGE(SEQUENCE(5,1,2+{5}))` as 7 where `2+5` gives 9, and that `=SEQUENCE({2})` differs from `=SEQUENCE(2)`. No
Microsoft documentation addresses a one-cell array in a one-value parameter; settled with Codex (consult on #979).

## Rule

What is PERMITTED to answer the call's whole answer over one-cell operands: operands none of which is an array in
Excel, that is a number, text, logical or error written or calculated as a value, a one-cell reference, and a call
answering one value. An operand that is an array of one cell (an array constant, or a call `keepsOneCellAnswer` names
answering a one-cell table) makes the call answer only the first cell of what it answers, wherever it is read: that is
what lifting over a one-element array gives, the element's answer reduced to its first cell.

Where the read keeps a one-cell table's shape (`keepsOneCellTable`, a LET body) the call is lifted element by element as
before. Elsewhere the call still reads its arguments as it always has, so draws, errors and read-ahead are unchanged,
and `evaluateCallOverArrays` reports that it saw a one-cell array; `calledAnswer` then keeps the handler's first cell.

A call lifted over a one-cell array answers its first cell as a value, as every other reader (a range end, a
criteria, a cell) has always received it. That it was an array in Excel is noted for the operand reading it
(`oneCellLiftNotes.ts`, its depth counted where `evaluateNamed` opens an evaluation): the note is taken only at the operand formula's own depth, so a call inside an aggregate
(`SUM(INDEX(A3:A3,{0}))`) does not make the aggregate an array. A call answering one cell over a range beside a
one-cell array (`IFERROR({2}+A1:A1,0)`) is noted the same way. So is a call answered through a rewrite of itself, which is evaluated a level deeper (`relayedToSameCall`), a held draw, or a blank element. Outside a shape-keeping read a call operand is read as
it always was, and is an array where it answered a table or its call was noted; only a call `keepsOneCellAnswer`
names (SORT, SEQUENCE, a slice of an array, LET) is noted where it answers a one-cell table (`calledAnswer`); no
operand is read with its shape kept outside a shape-keeping read. A choosing function counts only its deciding operands: decided
on one value it answers its chosen argument whole, its unused arms unread. A one-cell error is no array.
Earlier forms failed review: reading every operand with its shape kept took a lookup's lift over a one-cell column
index and skipped its table's draw, and moved a drawing MAKEARRAY under a catcher onto another path; deciding array-ness from the operand's text called arrays what answered
values (`REGEXEXTRACT("2","2")`, an IF's unused arm); answering a kept one-cell table let it reach a range end, which
refused it (`SUM(IF(ABS({1}),A1,A2):A3)`).

## Left out

- Open after round 8: a noted operand's `lifted` flag is set but the dispatch does not read it, so a call reading a
  noted operand reads it again (`ABS(SEQUENCE({2},1,RAND())+0)` draws twice where main draws once). Reading the flag
  fixes that but moves a drawing MAKEARRAY under a catcher; the two need telling apart first.
- Open after round 8: an unused failing fallback (`IFERROR({2},SORT(1/0))`) loses the successful deciding array, as on
  main.

- A catcher over a lifted call's error (`IFERROR(VLOOKUP(1,{1;2},SORT(…)/0,FALSE),9)`) answers a value where Excel
  answers a one-cell array, so `SEQUENCE` over it spills in the direct and the LET form alike, as on main.

- A drawing reference-capable operand (`ABS(INDEX(A1:B3,{0},1+(RAND()>0.5))+0)`) is read twice, as main already reads
  it for `{1}` in that place: the lift hold does not hold a call that may answer a reference.

- `IF`, `CHOOSE` and `INDEX` answering a one-cell array (`=SEQUENCE(IF(TRUE,{2}))`) spill in the direct and the LET form
  alike; Excel lifts there too, but both forms agree and the LET form's binding is its own matter.

- `literalArgumentsCall.ts`'s description of `SEQUENCE({2})` as answering differently by read is now stale for the
  lift, but the refusal it describes costs only a second calculation; left as is.

## Verification

- `tests/engine/test_oneCellArrayArgumentLift.ts`: the issue's table, direct and LET forms alike with C2 blank and
  filled; `SEQUENCE({2})` in the cell, under SUM, IF and IFERROR; scalar, reference and one-value-call controls still
  spill; generated check that each direct form answers as its LET form.
- `tests/engine/fixtures/array-arguments-lifted-excel.json`: Excel's recorded INDEX cases with a one-cell array position.
- `tests/engine/test_decidingOperandsReadOnce.ts`: the pins of the read-whole answers move to Excel's.
