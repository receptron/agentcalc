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

`callValue` reads a call operand with the shape kept outside a shape-keeping read only where it is PERMITTED to
answer a one-cell array (`mayAnswerOneCellArray`): a call `keepsOneCellAnswer` names; an `IFERROR` / `IFNA` whose first
argument is, or calculates over, a one-cell array constant or such a call; any other call one whole argument of which
is such a constant or call (`INDEX(A1:A3,{0})`, itself lifted). Any other call is read as before: reading every call
so takes calls inside it element by element and changes draws away from the LET form. A one-cell error read so is no
array, as `answerKeepingOneCell` never keeps one.

## Left out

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
