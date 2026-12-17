# fix: an argument read as a reference is calculated once (#233)

## Problem

`referenced` (functions/workbook-info.ts) tells whether an argument is a reference before it calculates the value, and
the telling calculated parts of the argument:

- a choice's condition: `ISREF(IF(RAND()<0.2,1,2))` drew the condition while deciding the choice, then calculated
  the whole IF again;
- a LET it cannot inline: `LET(x,{1,2},2)` was calculated to decide, the value dropped, and calculated again;
- an error: a returned error value, a caught throw and a failed reference all read as one kind, so AGGREGATE read a
  computed k again after an error and answered from a later draw.

## Fix

- `readingThrough` (referenceThroughChoice.ts, pure) walks an argument as `referenceThrough` does, keeping what each
  step decided: the reference or error code it names, the one value a choosing call or LET answered while it was
  decided, or the argument a choice reached, left to calculate. `referenceThrough` is now that walk read for a
  reference only.
- `argumentReading` (chosenArgument.ts) supplies the steps; `referenced` reads through it and calculates at most the
  argument the choice reached, once.
- `referenced`'s error kind says whether the calculation returned the error. AGGREGATE keeps such an error as k; a
  failed reference or a thrown calculation is read again, as before.

## Scope

- AGGREGATE reads k (functions 14 to 19) again as it was decided: the reference or operand a choice reached (through a
  LET, the LET itself), so a
  failed reference is retried without choosing the operand again. Functions 1 to 13 calculate every reference argument
  as written: a reached reference, or the union a catcher answered, is filtered differently from the call that reached
  it, so writing it in would make the answer depend on which argument it is. A choice in their fourth argument is drawn
  again: another draw happens, as on main, though the reading's draw comes first, so which draw is used can differ. Whether the fourth argument is refused is told from the reading already made; the others from what
  is written. An error code met while deciding a choice is read again from the choice, as a failed reference is.
- Not here: a failed reference is retried whole, so a choice inside it (`INDEX(A1:A4,IF(RAND()>0.2,9,1))`, an OFFSET
  offset chosen by IF) is drawn again on the retry, on main as well.
- Not here (each draws a choice's condition twice on main as well, and needs a change inside chosenReading.ts): a
  condition answering an array (`IF(RANDARRAY(1,2)<0.2,1,2)`), INDEX reading area_num before it declines a lifted pick,
  a choice in the fourth argument of functions 1 to 13, a choice IFERROR or IFNA
  returned as a blank element, and the work a LET or XLOOKUP probe repeats when it cannot write its bindings (no answer changes, as the probe runs
  only for calls that answer alike again).

Every caller of `referenced` (AGGREGATE, CELL, FORMULATEXT / ISFORMULA, ISREF, SHEET, SHEETS, PHONETIC, GETPIVOTDATA)
reads the argument through it. A caller that reads the argument again afterwards (GETPIVOTDATA's data_field is read
in two places) is not changed here.

## Verification

- Old against new over generated arguments (choices, LETs, IFERROR / IFNA, IFS, SWITCH, INDEX, OFFSET, INDIRECT,
  XLOOKUP, values, errors, arrays, unknown sheets) through every caller, several seeds: answers differ only where the
  old code calculated the whole call and that evaluation disagreed with the argument the call chooses; each changed
  answer in those generated cases is the one the chosen argument gives, apart from a sheet name that does not exist.
  A choice whose decision evaluated a LET, LAMBDA or range operator (a LET as IF's condition, `A1:INDEX(…)` as
  IFERROR's value) is read as a reached LET is: the reference it reaches is kept, as on main, and its value is the
  choice calculated again as written, so such a condition can be calculated again when its value is needed. Deciding reads a LET otherwise than
  the call's own evaluation does, and a range's shape is known only once it is resolved. A choice is
  read from its decision only when every array operand it is lifted over is either a call the decision evaluated,
  each occurrence counted once (two calls spelled alike are two draws), or an unreached LET binding only literals
  (`LET(x,TRUE,x)`); anything else, a range, an array constant, a spill reference or another unreached call, leaves
  the choice calculated again as written when its value is needed, since its shape and the cells it reads are the
  whole call's (review 12-14). This rejects some choices that would be safe, on purpose: the rule lists what it
  permits. Reference
  readers outside these functions (ROW, OFFSET) decide it as on main.
  A LET is inlined, as on main, only to tell what kind of argument it is. A reference or error code it reaches (an
  error code written as the chosen argument included) is kept for the callers that need the reference itself (ISREF,
  SHEET, FORMULATEXT), but AGGREGATE's k is the LET calculated, and a failure is read again from the LET. Anything else
  is the LET calculated as written, by LET's own binding rules (an omitted binding, bound text, a union, a value a
  choice inside it answers). Tests pin these through AGGREGATE and SHEET at main's answers. A picker (TAKE,
  DROP, XLOOKUP) is read the same way: the reference it picks gives the argument's identity, and its whole call gives
  k, so the cells it picks from are read. An earlier revision read XLOOKUP's array if_not_found as that array;
  `AGGREGATE(14,4,A1:A4,XLOOKUP(9,A1:A4,A1:A4,{1,2}))` is now `#VALUE!` again, as on main, and Excel's answer for it is
  not known. AGGREGATE's functions 1 to 13 with a value, an error, a table, a blank
  padding or a one-cell table as the fourth argument (`1/0`, `NA()`, `SUM(A1:A2)`, `IF(TRUE,2,3)`,
  `IF(TRUE,{1,2},{3,4})`, `EXPAND(A1,3,1,)`, `IF(TRUE,{"x"},0)`) answer as on main, which the same tests pin.
- `tests/engine/test_referencedReadOnce.ts`: draw counts through a stub context for ISREF, SHEET, SHEETS, FORMULATEXT,
  PHONETIC, CELL and AGGREGATE (ISFORMULA shares FORMULATEXT's reading; GETPIVOTDATA is not counted). The draw-once
  counts fail on the old code; the tests pinning main's answers (functions 1 to 13 drawing again, written code, LET) pass
  on it by design. `tests/engine/test_referenceThroughChoice.ts`: `readingThrough` in both directions.
