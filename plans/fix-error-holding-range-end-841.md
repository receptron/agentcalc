# fix: a LET or catcher range end naming a cell that holds an error answers the reference (#841)

## Finding

Beside `:`, `passedReference.ts` passed an IFERROR, IFNA or LET only where the reference it answers held no error:
`answersAgree` read any error as disagreeing, and the catcher forms checked each passed cell with `holdsNoError`.
Such a call then passed nothing and the range read the call's value, the cell's error: with A1:A5 = 1..5 and
B3 = 1/0, `=ROWS(LET(x,B3,x):A5)` and `=ROWS(IFNA(B3,A1):A5)` answered #DIV/0!, where `=ROWS(B3:A5)` and the IF
spelling `=ROWS(IF(TRUE,B3):A5)` answer 3.

## Target

Excel: a reference-answering LET, IFNA or IFERROR beside `:` yields the reference; a cell's error is read only where
the range's cells are read (`SUM` of the range still answers it, `ROWS`, `COUNT`, `ISREF` do not).

## Fix

What is permitted, unchanged in shape: the forms `passedReference.ts` already lists. Within them, a passed reference
is now the call's answer whatever its cells hold:
- IFERROR or IFNA with a plain-cell first argument: that cell where the call does not catch its value; the second,
  a plain reference, where it does. Neither is read for errors any more.
- A calculated first argument (`IFERROR(1/0,B3)`) keeps main's refusal of a fallback holding an error. Review round 11
  found that passing it there meets an aggregate that has already chosen to read the argument as one value beside a
  draw (`SUM(A1:IFERROR(1/0,A3),RAND())`, #VALUE! on main for a number in A3), turning a caught #N/A into #VALUE!.
  That aggregate fault and this remainder are #991.
- LET with plain references only (`plainLetReference`): kept where the LET answers what its reference does, now by
  `answersAgreeErrorsIncluded`, which reads each cell as IFERROR reads it (a number that is not finite as #NUM!) and
  lets errors of one code agree. Such a LET answers its reference by its writing alone, so an equal error is the
  reference's own — only for a LET written in ASCII throughout. Outside ASCII a name may upper-case to a cell or
  another name LET does not read alike (`ı1` to `I1`, `ǰ` to `J̌`, `ﬀ` to `FF`), so `LET(ı1,A3,I1:I1)` answers A3:A3
  and `LET(ǰ,A1,J̌)` #NAME? while `plainLetReference` reads I1:I1 and A1. Such a LET keeps main's strict agreement,
  deliberately even where it does name its cell (`LET(ı1,A3,ı1)`), as writtenLetEnd.ts already refuses names outside
  ASCII. `plainLetReference` itself is unchanged from main (review rounds 3–6: five findings on LET's names; patching
  its reading lost valid forms each time, so the error agreement was narrowed to ASCII instead).
- A LET deciding a call (`letReference`) keeps main's `answersAgree`, no error agreeing: there the LET's error may be
  a call's own (an inner spaced `LET (…)`, an IF / IFS / SWITCH given a count it does not take) and equal the cell's
  by chance (review round 2; the third finding on this rule, so the rule was narrowed rather than patched).
- Each form is a call only with its name written against its bracket (`adjacentCallParts`): a spaced name
  (`LET (x,A1,A3)`) is no call to the evaluator, and with equal errors agreeing its own error could otherwise pass the
  cell it would name. Spaced catchers passed a reference on main; they now read as the evaluator reads them.
Anything outside the permitted forms reads as before.

### Cell-level permit (review rounds 11–12, after #995 and #997)

Passing an error-holding reference changed answers that were correct by accident wherever a reader around the call had
already chosen to read the argument as one value: a drawing sibling (`SUM(…,RAND())`), a choice's answer read by
SUMIF, COUNTIF or a lifted call. Rather than patch reader by reader, the error agreement is granted only under one
permit, decided from the cell's own formula as written (`errorPassingPermit.ts`, fed as `passesErrors`): the range is
the whole formula or a whole argument of a plain reader held by no other call (`endsBesideOneCell`, the same test the
written-LET permit uses), the formula holds no other range end beside a call (round 13: two ends each
hiding only itself could be decided apart), and the formula around the call draws, samples, reads the clock and calls back nothing and
writes no name but a called built-in (database functions excluded), a cell, a number or a logical (the #995 scans).
The cell's own formula as written must also write no whole row or column: the evaluator bounds one by probing the
sheet before the call is read, the same refusal #1006 makes for a plain LET passed unread. Where #1006 passes a plain
LET unread, that already answers as the reference written, so the permit only widens the LET comparison elsewhere.
Without the permit every path reads as on main. `CHAIN_NAMES` moved to `chainNames.ts` so `choiceRanges.ts` can share
it without importing `functions/chosenArgument.ts`.

## Left out (filed)

- #982: the LET agreement check and the catch decision read the cell, so a cell depending on the formula loops
  where the written reference does not (as on main, error or not).
- #991: a catcher with a calculated first argument over a fallback holding an error, and the aggregate fault it
  would expose beside a draw.
- #984: a LET deciding a choice whose decided cell holds an error still answers the error.
- #987: a whole column or row passed beside `:` loses its whole-line extent (on main with error-free cells).
- #983: a catcher range end inside an outer call's deciding argument loses the range's spill (as on main for an
  error-free cell).

## Checked

- Generated formulas (catchers, LETs, nested catchers, IF-bound LETs over error, value, blank and range cells, each
  beside seven readers), old against new: every changed answer equals the formula with the reference Excel passes
  written in the call's place. Formulas still differing from that written form differ on main too, for restrictions
  this change does not touch (nested catchers, a `(F8)` or IF first argument, a decided LET under `COUNTBLANK` or
  calling NA, a fallback range holding formulas).
- New `tests/engine/test_errorHoldingRangeEnd.ts`: the issue's rows, the fallback and LET-bound forms, and a seeded
  comparison against the written cell, red on main.
