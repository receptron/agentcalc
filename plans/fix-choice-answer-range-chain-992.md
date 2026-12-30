# fix: a range ending at a passing IFERROR, IFNA or LET in a choice's answer reads as the range written there (#992)

## Problem

With A1 = 1, A2 = 2 and A3 = 7, `=SUM(IF(TRUE,A1:IFERROR(A3,A3),1))` and `=SUM(IF(TRUE,A1:LET(x,A3,x),1))` answered
`#VALUE!`, `=SUMIF(IF(TRUE,A1:IFERROR(A3,A3),1),1)` 0, and `=ABS(IF(TRUE,A1:IFERROR(A3,A3),1))` `#VALUE!`, where the
same formulas with `A1:A3` written in the answer answer the range. A catcher or LET beside `:` is replaced by the
reference it passes (choiceRanges.ts) only where it stands outside every choosing call, so a branch never taken is never
decided; inside a choice's answer it is resolved only when that answer is evaluated on its own. Three readers decide the
argument's shape before that, from the text of the chosen answer or of the choice:

- the aggregates (`argumentValues`, statistical.ts) follow `chosenOf` to the answer `A1:IFERROR(A3,A3)`, which is no
  reference by its text, and evaluate it as one value;
- a handed argument (`chosenReferenceBy`, answeredReferences.ts) looks for the reference a choice answers only where an
  argument is a written reference (`mayNameReference`), so SUMIF and COUNTIF read the choice as a value;
- the registry's `answersTable` reads a range with a call end as no table (`isRangeWithNonReferenceText`), so a lifted
  call (`ABS`) reads the choice as one value.

This change fixes the first only; the other two are left as on main (below).

This blocks #841 (PR #981): passing an error-holding reference there turns answers correct by accident into wrong ones.

## Rule (what is permitted)

A chosen answer is a **passing chain** when the whole of it, outer brackets allowed, is one range chain of exactly two
operands, each a plain reference or an unbracketed call written against its bracket that is

- IFERROR or IFNA of two arguments, the first a plain cell and the second a plain reference, or
- a LET plainLetReference.ts reads (bound values and calculation plain references or names bound to them).

Then a permitted reader (SUM, AVERAGE, MIN, MAX, COUNT, AND, OR, XOR; chosenRangeChainReaders.ts) reads a chosen
passing chain as the reference the evaluator resolves it to on its own (`resolveChoiceRanges`), where that is one plain
reference and the argument answers alike each time it is evaluated: it calls only built-ins and writes no drawing,
sampling or clock name anywhere outside its literals (`writesDrawingName`), and writes no other name it does
not call than a logical, or a cell, a sheet, a number or a LET- or LAMBDA-bound name that no function answers to
(`writesOnlyPlainNames`: a function handed by name may answer anew, however it is spelled or bound), decided once on the whole
argument the reader was handed and kept for every choice inside it (`chainReadingFor`) (`aggregateChosenOf`, chosenArgument.ts).
The cell's own formula as written must also permit it (`cellFormulaAnswersAlike`, `cellFormulaReadsChains`): it answers
alike each time by the same scans (no draw, sampler or clock anywhere, a sibling argument included; a cell-shaped name
off Excel's grid, such as `XFE1`, is a name), it uses no defined name (one the workbook expands, a spelling a LET
binds later included), it writes at most one range operator beside a call (`rangeOperatorsBesideCalls`), and it calls
no LAMBDA and no helper that calls a function or formula text back (`callsBack`: MAP, REDUCE, SCAN, BYROW, BYCOL,
MAKEARRAY, GROUPBY, the solvers and the rest; a named LAMBDA is a defined name). A database function counts as no
built-in in these scans (`REGISTERED_BUILT_INS`): it evaluates its criteria cells' formulas once per record in the
calling cell's context, out of sight of that cell's formula. Otherwise
every chain in it reads as on main. Two chains in one formula can be read apart: one reader resolves its chain while
another cannot follow its own (a LET bound to a table, `LET(x,SEQUENCE(1),IF(x,R,1))`), so a comparison of the two
differs from both main and the written form. The formula is read from the cell (`ownFormula`), not the evaluator's root
text, because a reader evaluated in a nested context has no root text and must decide as the outermost one does
(`IF(TRUE,SUM(C),0)`). A helper calling back evaluates one written chain again on each pass, deciding its choice as a
value on one and as a table on another, so one reading resolved and another not combine (`MAP({1,0},LAMBDA(x,…))`).
The decision is kept per evaluator context, so a call scans the formula once.
The evaluator marks the context of a permitted function it calls (`readsChosenRangeChains`); a function handing its
context to another (SUBTOTAL, AGGREGATE) keeps its own mark. `chosenOf` itself, and so every probe of an argument
ahead of its call (`chosenReferenceBy`, `writtenInPlace`, `referenceNamedBy`), reads as on main.

Why only there: resolving the chain reads its end cells. An aggregate reads the argument's cells anyway, at the same
point, so the read is the one the written range takes. A probe runs before the call and for arguments the call may
never read (an XLOOKUP or FILTER fallback, ISOMITTED, an argument after an earlier error, a call of a wrong argument
count). Resolved there, the chain read its end early, and a formula's own cell read that way failed as circular where
the written range does not (the review found this rule broken repeatedly, so it was inverted to what is permitted).

A formula that draws or reads the clock anywhere reads as on main: a call lifted over the aggregate
(`SUM(IF(RAND()<0.5,…),1)+A1:A2`) evaluates it once per element, deciding the choice again each time, so a resolved
chain would add up the answers of two decisions where the written range takes one. Main repeats the decision there for a
`LET(x,A1:A3,x)` answer too (#1000). Deciding this per argument left a sibling's draw to lift the call and decide
the chain's choice again (`SUM(IF(RAND()<0.5,1,A1):A1,LET(y,1,IFERROR(A1,A1):IFNA(A3,A3)))`), so it is decided once
on the cell's formula, as #1002 decides a drawing pick ahead.

Every other reader reads as on main. Each reader left out does more than read its arguments' cells in order: SUBTOTAL
and AGGREGATE filter nested totals and hidden rows from references they recognise by text, the A functions count a
formula answering "" from the argument's text, and LARGE, SMALL and the percentiles read their other argument first.
The review found those one at a time, so the readers were inverted to a permitted list.

The registry's `answersTable` reads as on main too.

## Left out

- SUMIF, COUNTIF, COUNTA and the other readers handed a reference ahead of the call: the hand-over is a probe, and a
  probe may not read the chain's end (above). Their own argument reads as on main; a resolved aggregate nested inside
  it (`COUNTIF(IF(SUM(IF(TRUE,C,1)),C,1),1)`) can still change what that argument decides.
- A calculated or drawing catcher end (`A1:IFERROR(1/0,A3)`, `A1:IFERROR(RAND()/0,A3)`): as on main (#991).
- IF, CHOOSE, INDEX and other choice or reference-call ends inside a choice's answer (`IF(TRUE,A1:IF(TRUE,A3),1)`):
  as on main, filed separately.
- An argument holding a `$` (`A$3`, `$A$3`, anywhere in it, a LET binding included), a quoted sheet name or a
  leading-dot number (`.5`): the name scan reads names by their characters alone and refuses them, so they read as on
  main.
- A chain of three operands or more (`A1:IFERROR(A3,A3):A2`): resolved here to no one reference, and read as a table it
  loses its blank cells.
- A call lifted over the choice (`ABS(IF(TRUE,A1:IFERROR(A3,A3),1))`): the registry reads a formula's shape from its
  text alone, so claiming a table there cannot tell a catcher that passes a cell holding an error, which passes nothing; claimed,
  `IFERROR(IF(TRUE,A1:IFERROR(A3,A3),1)+RAND(),RAND())` drew its sibling before the fallback. It reads as on main.
- A catcher range in the deciding argument (`SUM(IFERROR(A1:IFERROR(A3,A3),1))`): #983.
- A catcher that passes a cell holding an error (`IFERROR(A3,A3)` with A3 an error) passes nothing, as on main (#841,
  PR #981). One whose first cell holds an error it catches passes its fallback (`A1:IFERROR(A3,A2)` reads A1:A2; IFNA
  catches only `#N/A`).

## Verification

- `tests/engine/test_passingRangeChain.ts`, `tests/engine/test_chosenRangeChainReaders.ts`: the pure rules in both directions.
- `tests/engine/test_choiceAnswerRangeChain.ts`: the issue's aggregate formulas, each aggregate against the written
  range, a drawn, clock or callback-drawn decider and a lift over a drawn decision as on main, every other reader as on main, the sibling draw of a catcher passing an error, a catcher's fallback, ends
  unread ahead of the call reading them, and the left-out forms as on main.
- A generated comparison of main, the written form and this branch over passing and non-passing ends, choosing calls,
  readers and A3 values (a number, `#N/A`, text, blank, `#DIV/0!`), answers and draw counts compared whole: no formula
  that answered as its written form on main answers otherwise here. Its scope is those formulas; a drawing end cell is
  read before the formula's earlier draws, as main's own top-level catcher reads it (#996).
