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

This blocks #841 (PR #981): passing an error-holding reference there turns answers correct by accident into wrong ones.

## Rule (what is permitted)

A chosen answer is a **passing chain** when the whole of it, outer brackets allowed, is one range chain of exactly two
operands, each a plain reference or an unbracketed call written against its bracket that is

- IFERROR or IFNA of two arguments, the first a plain cell and the second a plain reference, or
- a LET plainLetReference.ts reads (bound values and calculation plain references or names bound to them).

Then:

1. `chosenOf` (chosenArgument.ts) writes a chosen passing chain as the reference the evaluator resolves it to on its own
   (`resolveChoiceRanges`), where that is one plain reference; else the answer as on main. Every reader following
   `chosenOf` (aggregates, `writtenInPlace`, `referenceNamedBy`, `argumentReading`) reads that reference.
2. `chosenReferenceBy` also looks for the reference of a choice with a passing chain among its arguments; what it finds
   is decided as before (`alikeReferenceOf`, which never decides a drawn call ahead).
3. The registry reads a choosing call as possibly answering a table where an argument in a place not deciding is a
   passing chain of plain catchers naming no sheet and no other argument writes a call at all, so nothing in the call
   draws or calculates beyond plain reads. LET chains need no such reading: a LET call already reads as possibly
   answering a table.

Anything else reads as on main.

## Left out

- A calculated or drawing catcher end (`A1:IFERROR(1/0,A3)`, `A1:IFERROR(RAND()/0,A3)`): as on main (#991).
- IF, CHOOSE, INDEX and other choice or reference-call ends inside a choice's answer (`IF(TRUE,A1:IF(TRUE,A3),1)`):
  as on main, filed separately.
- A chain of three operands or more (`A1:IFERROR(A3,A3):A2`): resolved here to no one reference, and read as a table it
  loses its blank cells.
- For lifted calls only, a choice that writes any other call (`IF(RAND()<2,…)`, `IF(ISNUMBER(A1),…)`) or a chain naming
  a sheet (`S!A1:IFERROR(S!A3,S!A3)`): the registry cannot tell a missing sheet or a draw there, so these read as on
  main; aggregates, SUMIF and COUNTIF read them through rules 1 and 2.
- A catcher range in the deciding argument (`SUM(IFERROR(A1:IFERROR(A3,A3),1))`): #983.
- A passing catcher whose cell holds an error passes nothing, as on main (#841, PR #981).

## Verification

- `tests/engine/test_passingRangeChain.ts`: the pure rule in both directions.
- `tests/engine/test_choiceAnswerRangeChain.ts`: the issue's formulas, each reader against the written range, the
  blank cell kept, a lifted spill, a drawn decider's draw count, and the left-out forms as on main.
- A generated comparison of main, the written form and this branch over passing and non-passing ends, choosing calls,
  readers and A3 values (a number, `#N/A`, text, blank, `#DIV/0!`), answers and draw counts compared whole: no formula
  that answered as its written form on main answers otherwise here.
- `isPlainReference` moved to plainReference.ts so the registry does not import unionCalls.ts; old and new
  `isPlainReference` and `plainLetReference` compared over generated texts agree.
