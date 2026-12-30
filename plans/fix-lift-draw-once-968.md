# fix: a call lifted over a drawing call inside one of its arguments draws it once (#968)

## Problem

With A1 = 1, `=SEQUENCE(1,1,RANDARRAY(1)+0)` and `=ABS(SEQUENCE(1,1,RANDARRAY(1)+0))` drew RANDARRAY twice, where
`=LET(h,SEQUENCE(1,1,RANDARRAY(1)+0),h+0)` draws once; so did any lifted call over a drawing table call written short of
its whole argument (`=ROUND(RANDARRAY(1)*10,0)`, `=ABS(RANDARRAY(1)+0)`). The lift probe (`evaluateCallOverArrays`)
reads the operand, falls back to the call's own reading, and the keeper (computedRangeReads.ts) keeps only a whole
argument, so the call reads the operand again. #956 (PR #967) fixed this for IFERROR and IFNA only
(liftDrawHold.ts `heldLiftDraws`, liftDrawReading.ts).

## Change

Extend #967's hold rather than add a second mechanism: `heldLiftDraws` no longer asks for a catcher. Stated as what is
permitted; anything else reads as before.

- The call is a public built-in `keptCall` permits (no Database function), not LET or LAMBDA, written whole with an
  argument count the registry says it takes.
- No argument, with the call operands the lift read written as `0` and error literals read as values, may hand a
  callback (`mayHandCallback`): a callback body is read through the call's own readers. IFERROR and IFNA take no
  callback and skip this check, so #967's holds beside an argument binding its own names (`SUM(LET(x,1,x))`) stay.
- An argument holding a call operand writes no range operator outside those operands and outside every call that holds
  none of them (a range inside such a call is that call's argument, beside no held value). An argument holding no call
  operand may write a range: it is read as written, as before. Calls are found from `formulaTokens`, so an error
  literal before one (`#N/A/SUM(A1:A3)`) hides none. This widens #967's rule, which refused a range in either
  catcher argument.
- Everything else is #967's rule unchanged: every call operand read one cell, no failure, nothing handed by a decision,
  at least one draw, each held operand between brackets, commas or operators, a held value or a value-grammar call that
  `keepsOperand` permits and hands no function by name, and one drawing operand short of its whole argument.

## Left out

- A range beside the held operand, or applied to a bracket holding it (`(RANDARRAY(1)+0):A3`), and a call holding both
  the operand and a range (`SUM(A1:A3,RANDARRAY(1)*2)` written inside an argument) read as before.
- A reader that reads the lifted call again (ROWS, TYPE, a range ending at the call, #896) draws once per reading; each
  reading now draws one fewer.
- A call whose answer spills from a one-cell array operand (`SEQUENCE(RANDARRAY(1)*2+1)`) spills as main does for the
  same drawn value; main's LET form reads one cell there, as it does for any one-cell array (`SORT(0.8)`), which is
  out of scope here.
- The callback check reads every error literal the engine writes (`#CALC!`, `#SPILL!`, `#ERROR!`) as one token.

## Verification

- `tests/engine/test_liftDrawOnce.ts`: the issue's rows against their LET forms; a generated grid of calls, drawing
  operands, forms and readers whose draws equal the LET form's (answers too where no shape is asked); `heldLiftDraws`
  holding for non-catcher built-ins and refusing LET, LAMBDA, a Database function, a workbook name, an internal name,
  a wrong argument count and a callback argument (in the draw's own argument too, and behind an error literal).
- `test_oneValueFoldLift.ts`, `test_liftedOperandReadOnce.ts` and `test_ifDecisionDrawOrder.ts` pinned main's extra
  draw for a lifted call over an operand short of its argument; those pins now compare against the LET form.
- `tests/engine/test_catcherLiftDrawOnce.ts`: the range cases moved to the widened rule (other argument, a call holding
  no draw) and new refusals for a range applied to a bracket or a call holding the draw.
- Differential against main over two generated corpora (calls crossed with operands, forms and readers; a second with
  range-writing calls): every changed formula answers and draws as its LET form, or draws fewer than on main where a
  reader reads again or the formula writes two draws; every unchanged one answers and draws as on main.
- Each refusal clause of `holdsLiftReads` and `refusesHolding` removed in turn turns a test red.
