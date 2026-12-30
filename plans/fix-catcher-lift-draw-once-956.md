# fix: a catcher lifted over a drawing call draws it once (#956)

## Problem

With A1 = 1, `=IFERROR(RANDARRAY(1)/0,A1)` and `=IFNA(RANDARRAY(1)*NA(),5)` drew RANDARRAY twice, where
`=LET(h,RANDARRAY(1),IFERROR(h/0,A1))` draws it once; so did the same catcher ending a range
(`=SUM(IFERROR(RANDARRAY(1)/0,A1):A3)`) and a fold the evaluator lifts over
(`=IFERROR(REDUCE(1,{1},LAMBDA(a,b,RANDBETWEEN(a,b)))/0,A1)`).

`evaluateCallOverArrays` (arrayEvaluation.ts) reads each call operand to decide whether the catcher is taken element by
element. When every operand reads one cell it falls back to the catcher's own reading, handing each value to
`operandKeeper` (computedRangeReads.ts), which keeps it only for a whole argument: an operand inside a larger argument
(`RANDARRAY(1)` in `RANDARRAY(1)/0`) was read again by the catcher, drawing again. The same held whether or not the
catcher caught anything (`=IFERROR(RANDARRAY(1)*2,A1)`), and for a drawing call in the fallback.

## Change

Stated as what is permitted (liftDrawHold.ts `heldLiftDraws`, pure); anything else is read as before.

- The call is IFERROR or IFNA with its two arguments.
- The lift read every call operand of the call one cell, with no failure, and no operand's value was handed by a
  decision; at least one read drew.
- Neither argument writes a range operator `:` outside the call operands the lift read (tokens, so a colon in a string
  or inside such an operand does not count; a scalar call such as `SUM(A1:A3)` is no operand, so its colon counts).
- Every operand read stands between an opening bracket, a comma or an operator and a closing bracket, a comma or an
  operator, spaces aside: a value followed by a bracket (`RANDARRAY(1) (A1,A3)`) is read as a call, beside a space as
  an intersection, otherwise than beside LET's bound name.
- Every operand read is a call standing within one of the two arguments that is either a value LET already holds
  (`LET.VALUE(n)`) or answers a value by its grammar (valueGrammar.ts, so no reference call, LET or LAMBDA) and is one
  `keepsOperand` permits (no chart, no Database or workbook function) and hands no function by name (`handsNoFunction`:
  `REDUCE(1,{1},MYADD)` calls a workbook function the keeper's text check cannot see); at least one drawing one stands short of its whole argument
  (a whole argument alone is the keeper's case).

Where permitted, liftDrawReading.ts writes each value read in its operand's place, held as LET holds a bound value
(`LET.VALUE(n)`), and the call is read on that text, read-ahead values carried over as other call rewrites carry them.
Every operand read is held, drawing or not: an operand left as written would be read again by the rewritten call's own
lift, so a drawing one would draw again and a sibling whose reading changes state (a chart, a workbook function) would
be read a third time; where such a sibling cannot be held the catcher reads as before. The result answers and draws as
the same calls bound by LET in written order. The parity is local to the catcher: a drawn decision the evaluator holds
ahead of the call (decisionsHeld.ts) is still taken first, and an operand whose own reading draws twice
(`SEQUENCE(1,1,RANDARRAY(1)+0)`) still does; the catcher adds no draw to one reading of each operand (#968).

`OperandRead` (arrayEvaluation.ts) gains `oneCell`, set only on the one-cell fallback: the value as its call answered
it (a one-cell array kept as one where shape is asked for), the operand's place, and whether its value was handed.

## Left out

- A catcher either of whose arguments writes a range (`RANDARRAY(1):A3`, `{#N/A}:RANDARRAY(1)`, a fallback `{#N/A}:A1`)
  reads as before: a range beside a held value reads otherwise than beside a name LET binds.
- A catcher read again by its reader (ISREF, COUNT, SUM over the catcher, #896) still draws once per reading; each
  reading now draws one fewer.
- A whole drawing argument with no other drawing operand is left to the keeper, as before.
- A LET-bound name standing for a one-value fold beside `:` answers otherwise than the written fold (as on main).

## Verification

- `tests/engine/test_catcherLiftDrawOnce.ts`: the issue's rows; a generated grid of catchers, drawing operands, first
  arguments, fallbacks and wrappers whose draws equal the LET-bound form's (and answers too where neither shape nor a
  range is asked); the order of two draws against the two-binding LET form; a workbook-function or chart sibling read as
  before; IFNA as well as IFERROR in the grid; ROWS pinned apart (its own second reading); a decision's handoff and the
  read-ahead carry followed through the probe and keeper wrapper (test_liftFailureReadOnce.ts); `heldLiftDraws` in both
  directions.
- Differential against main over a generated corpus (the generator crosses catcher, operand, first argument, fallback
  and wrapper): every changed formula draws fewer than on main, every unchanged one answers and draws as on main.
