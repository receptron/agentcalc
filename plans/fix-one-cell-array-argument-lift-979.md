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

Permitted only in a cell formula that, as written and as evaluated, calls only built-in functions answering alike
(`evaluatesAlike`), names no workbook function even bare, and names no drawing, sampling, clock or database function anywhere, called, handed on as a callback, or
seeded (`oneCellLiftPermitted.ts`). The decision is the whole cell formula's, at its depth among the cells under
evaluation, so a rewrite or a draw-free child cannot escape it. A cell formula naming a database function reads as
on main too, since the function evaluates its criteria cells' formulas again per record. Inside that replay the rule never applies (`beginReplayedFormula`), so the criterion reads exactly as on main: whether
its text reaches a draw only once names are written in is not known there. A criterion cell that lifts on its own may
then answer differently from its replay, as main's criterion cell and replay already can. A cell formula with a defined name or a table written
in, or any formula outside a cell, reads exactly as on main, spill and draws included. Telling a table an operand
spilled on main from a one-cell table a call answers takes the draws a second reading would take, so that case fails
closed (#1003).

Only a permitted reader receives the first cell (`firstCellHeld`). Each reader reads a lift in what it reads in one
of three ways (`LiftReading`):

- it holds: a handler that answers one value whatever its arguments are (`argumentLiftReading`: neither spilling,
  answering a chosen argument nor reading a shape, such as `SUM` or `MAX`);
- it inherits its own reader's way: a handler that takes every argument as one value (`SEQUENCE`, `ABS`), a LET,
  whose calculation is its answer, and an operand read that takes the lift as an array (a call lifted over it, a
  choice's deciding operand, an operator's operand). The cell's own formula holds, and so does a rewrite of a call or
  the call out of its brackets, which is read as that same call (`beginSameCall`, restored on return);
- an argument a refusing handler reads as one value (a choice's decision, a place it lifts over such as `MAKEARRAY`'s
  sizes, `INDEX`'s row or `XLOOKUP`'s lookup value) inherits the handler's reader's way, told from its other arguments by
  its written text (`inheritingArgumentsOf`), so the handler reads it again as the lift's probe read it;
- a choice's arm, read by the lift once a decision before it was lifted over one cell, inherits too, so the arm is read
  at the decision's size (`armAfterDecision`); after a scalar decision the arm is read whole;
- an expression whose references are read first (`SEQUENCE({2})+INDEX(A1,1)`) is evaluated again as the same
  expression, inside `beginSameCall`;
- it refuses: a slice such as `TAKE`, a choice's chosen argument, `INDEX` with a zero index, `ROWS` and `COLUMNS`. It
  gets the call's whole answer, as on main, and so does anything inheriting under it (`TAKE(SEQUENCE({2},1,2)+0,2)`).

The owner observed in Excel that `=MAX(SEQUENCE(TAKE(SEQUENCE({2},1,2),2)))` is 1, as main answers
(`fixtures/one-cell-lift-owner-excel.json`, an owner observation, not a formulon recording). Its LET form
`LET(h,SEQUENCE({2},1,2),MAX(SEQUENCE(TAKE(h,2))))` now answers 1 too, where main answers 2.

Where the read keeps a one-cell table's shape (`keepsOneCellTable`, a LET body) the call is lifted element by element as
before. Elsewhere the call still reads its arguments as it always has, so draws, errors and read-ahead are unchanged,
and `evaluateCallOverArrays` reports that it saw a one-cell array; `calledAnswer` then keeps the handler's first cell.

A call lifted over a one-cell array answers its first cell as a value, as every other reader (a range end, a
criteria, a cell) has always received it. That it was an array in Excel is noted for the operand reading it
(`oneCellLiftNotes.ts`, its depth counted where `evaluateNamed` opens an evaluation): the note is taken only at the operand formula's own depth, so a call inside an aggregate
(`SUM(INDEX(A3:A3,{0}))`) does not make the aggregate an array. A call answering one cell over a range beside a
one-cell array (`IFERROR({2}+A1:A1,0)`) is noted the same way. So is a call answered through a rewrite of itself, which is evaluated a level deeper as that same call (`beginSameCall`, restored on return; the reads that may calculate another cell run in the evaluator's own frame, so a chained cell holds no more stack), or a blank element. Outside a shape-keeping read a call operand is read as
it always was, and is an array where it answered a table or its call was noted; only a call `keepsOneCellAnswer`
names (SORT, SEQUENCE, a slice of an array, LET) is noted where it answers a one-cell table (`calledAnswer`); no
operand is read with its shape kept outside a shape-keeping read. A choosing function counts only its deciding operands: decided
on one value it answers its chosen argument whole, its unused arms unread. A one-cell error is no array.
Earlier forms failed review: reading every operand with its shape kept took a lookup's lift over a one-cell column
index and skipped its table's draw, and moved a drawing MAKEARRAY under a catcher onto another path; deciding array-ness from the operand's text called arrays what answered
values (`REGEXEXTRACT("2","2")`, an IF's unused arm); answering a kept one-cell table let it reach a range end, which
refused it (`SUM(IF(ABS({1}),A1,A2):A3)`).

Narrowed on the owner's direction after review round 17, failing closed: a formula outside these reads as on main.

- The cell formula writes no argument that may lift twice, outside its string literals (`writesAnArgumentTwice`,
  `repeatedArguments.ts`; numbers, strings, names, references and LET held values never lift). The rule is the whole cell's,
  so a repeat elsewhere in the cell cannot leave one lift reduced beside one whole. Every operand a call is lifted over is
  also written exactly once, compared in any case and outside literals
  (`occursOnceInCellFormula`). An operand reading a LET's held value counts as once, since the value is calculated once.
  `=INDEX(SEQUENCE({2}),SEQUENCE({2}))` and `=IF(SEQUENCE({2})=1,SEQUENCE({2},1,7),0)` read as on main.
- The formula names no IFS or SWITCH, no LAMBDA, and no function that calls one back (`NARROWED_NAME`: MAKEARRAY, MAP,
  REDUCE, SCAN, BYROW, BYCOL, GROUPBY, PIVOTBY, the integrators, root finders, minimizers, ODE and system solvers,
  and the series and calculus helpers taking a LAMBDA), nor any helper in the shared callback set (`callsBack`:
  RESAMPLE, ROLLING2, BOOTSTRAP.CI and the rest), which may call a built-in passed bare.

## Left out

- The shapes the narrowing sends back to main (an operand written twice; IFS, SWITCH, LAMBDA and callback helpers),
  where Excel and the LET form lift: filed as a follow-up.

- A call holding a draw, sample or clock read answers its whole answer over a one-cell array, as on main, where Excel
  and its LET form answer one cell (`ABS(SEQUENCE({2},1,RAND())+0)`, `SEQUENCE(ABS(RANDARRAY(1,1,2,2,TRUE)+0))`): #1003.
- A lift read by any other reader answers whole, as on main, where Excel would pass a one-cell array on:
  `=IF(TRUE,SEQUENCE({2}))` spills 1, 2, and `=ROWS(SEQUENCE({3}))` and `=ROWS(MAKEARRAY({3},1,LAMBDA(r,c,r)))` are 3.
- A lift whose first cell is an error answers as before (`MAX(SEQUENCE(IFERROR(INDEX({#N/A;3},{0}),2)))` 1, as on
  main): whether a reader takes that error as a one-cell array is not settled.
- A database criterion replayed per record never lifts, so a criterion cell lifted on its own (`=SUM(SEQUENCE({2}))=1`,
  TRUE) still fails its replay, as on main (`DSUM` 0).
- An unused failing fallback (`IFERROR({2},SORT(1/0))`) loses the successful deciding array, as on main (#1003).

- An error constant: `SEQUENCE(IFERROR({#N/A},2))` answers one cell, where binding `{#N/A}` by LET and catching it
  spills; the LET binding answers a value (TYPE 16) where the constant is an array (TYPE 64), as on main.

- A catcher over a lifted call's error (`IFERROR(VLOOKUP(1,{1;2},SORT(…)/0,FALSE),9)`) answers a value where Excel
  answers a one-cell array, so `SEQUENCE` over it spills in the direct and the LET form alike, as on main.

- A drawing reference-capable operand under a one-value call is read twice, as on main (`ABS(INDEX(A1:B3,{1},…)+0)`):
  the lift hold does not hold a call that may answer a reference (#1003, #228).

- `IF`, `CHOOSE` and `INDEX` answering a one-cell array (`=SEQUENCE(IF(TRUE,{2}))`) spill in the direct and the LET form
  alike; Excel lifts there too, but both forms agree and the LET form's binding is its own matter.

## Verification

- `tests/engine/test_oneCellArrayArgumentLift.ts`: the issue's table, direct and LET forms alike with C2 blank and
  filled; `SEQUENCE({2})` in the cell, under SUM, IF and IFERROR; scalar, reference and one-value-call controls still
  spill; generated check that each direct form answers as its LET form.
- `tests/engine/fixtures/array-arguments-lifted-excel.json`: Excel's recorded INDEX cases with a one-cell array position.
- `tests/engine/test_decidingOperandsReadOnce.ts`: the pins of the read-whole answers move to Excel's.
