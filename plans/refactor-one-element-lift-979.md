# A one-cell lift evaluates its element where the call was met (#979, stage 1)

Part of #979. Stage 1 of the staged redesign in the issue: a lift over one-cell operands must not hold the frames of a
lift over a table, so that reading a cell formula the way a LET body is read (stage 2) does not shorten the chains a
sheet answers. No answer changes.

## What changes

- `evaluateCallOverArrays` (`arrayEvaluation.ts`): where every operand is one cell and the call lifts (a range, or a
  one-cell array whose shape is kept), it no longer builds the table through `evaluateOverTables`. Inside `byElements`
  it asks for the refusal and the blank answer as before, then hands back a `OneElementLift`: the element's formula, its
  operand tables and the context.
- `callsEvaluated` passes it up as `{ element }`, and `evaluateNamed` answers it with `OneElementLift.answer()`: the
  element scope opened again (`enterElements` / `leaveElements`, split out of `byElements`), the evaluation looked up
  and called inside it as `elementValue` does (a bare call, `evaluateFormula` where none is set), a formula error its answer, the answer kept as a one-cell table where it was before.
- Nothing runs between the hand-back and the evaluation that reads the element scope, so closing it while the lift
  returns and opening it again in `evaluateNamed` is not observable.

## Why not zero frames

The element's formula is still evaluated by a nested `evaluateNamed`. Running it in the outer `evaluateNamed`'s own
frame needs that function to hold the element's state itself, and every local it gains enlarges the frame every chain
holds per cell: measured, a plain chain lost cells under `--jitless` with the element handled inline. So the element is
answered one call down, and the lift's cost per chained cell falls from the table path's frames to those few.

## Verification

- Old against new (throwaway harness, not committed): `origin/main`'s source exported beside the branch, whole
  workbook results (values, errors, charts, draws under scripted RAND) compared over generated formulas heavy on
  one-cell lifts, LET forms, one-cell ranges, catchers, lookups, nested lifts and drawing range arguments. Mutations of
  each decision (the failure's code, the first cell, the kept table, the blank answer, the element scope) each produce
  differences there.
- `tests/engine/test_oneElementLift.ts`: the property that outlives the harness. A call over a one-cell operand answers
  its element as the same call over a two-cell operand answers its first, with the same draws and error report. It
  goes red under each mutation above. Error criteria beside a drawing range are left out: they already answer apart by
  width on main.
- `tests/engine/test_oneElementLiftContext.ts`: host-built contexts that pin when and where the path reads the context (the cell's scope, the evaluation's lookup and bare call, the kept-shape read, a refusal check reshaping the cell), each as `origin/main` reads it.
- `tests/engine/test_cellChainDepth.ts`: frames per cell and chain lengths pinned for the one-cell range lift, the three
  LET forms, and the three direct forms stage 2 will route through this path. The lifted readings' pins fail on main.

## Left for later stages

- Stage 2: reading a cell formula the way a LET body is read, so the direct forms answer one cell.
- Stage 3: the permit for which formulas may be read so.
