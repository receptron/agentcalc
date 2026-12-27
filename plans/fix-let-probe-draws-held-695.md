# fix: a LET the union reading probes draws its leading direct draws once (part of #695)

## Finding

`=SUM(LET(v,RAND(),IF(TRUE,SUM((A1,B1))*v,(A1,B1))))` drew v twice and answered from the second draw. Before the
formula is evaluated, the union reading (`spreadUnionArguments`, evaluator.ts) asks `chosenAnswer` whether each whole
argument holding a union answers one; for a LET that may (`mayAnswerUnion`), `letCalculation` evaluates its bindings in
order and writes their values in. Where the calculation then answers no union, the probe's values are dropped and LET
evaluates its bindings again. #773 gated the probe on the text; this is the probe that runs and misses.

## Fix

Carry the probe's draws to the evaluation by holding them, as LET itself holds a binding's value (`LET.VALUE(n)`):

- `askedCalls` / `askedCallsWritten` (unionArguments.ts): the calls the union reading asks about, found by the same pass,
  every union left as written.
- `letWithLeadingDrawsHeld` (letDrawsHeld.ts, pure): a LET's leading run of bindings, as PERMITTED forms: a direct draw
  (`isDirectDraw`, heldDecisions.ts: RAND, RANDBETWEEN or RANDARRAY whose arguments draw nothing), held and written as
  its held value; a LAMBDA, a reference or a union, which the probe and LET both read on past without evaluating, left
  as written. The run stops at anything else, and after a draw whose value the probe does not write in.
- `evaluatedWithLetDrawsHeld` (decisionsHeld.ts), beside `evaluatedWithDecisionsHeld` in `evaluateNamed`: where an asked
  LET may answer a union and binds a draw first, each such draw is evaluated as LET evaluates a binding (a table of one
  cell stays a table) and held with its text, so it keeps LET's one-value mark; the formula is evaluated with them held
  and they are released after. A cell whose formula may fail on a missing sheet keeps its reading (`mayHoldDecisions`).

The probe and LET then read the held value; the draw is taken where the probe took it, ahead of the formula.

## Left out (still under #695)

- A draw after a binding the run stops at (`LET(x,INDEX(A1:B1,1,2),v,RAND(),…)`), and a binding that draws inside an
  expression (`RAND()*2`): holding them would need the probe's evaluation of a binding shared with LET's.
- A LET probed as a binding's value (`LET(t,LET(v,RAND(),IF(TRUE,v,(A1,B1))),t)`, let-lambda.ts) or chosen inside
  another choice (`SUM(IF(TRUE,LET(…),0))`).

## Checked

- Old (main) beside new over generated readers × LET bindings × calculations, RAND and RANDARRAY scripted (harness in
  the session scratchpad, not committed as half of it is main's code): every answer either equals main's with the same
  draws, or takes fewer draws and equals main's answer when main's script repeats the probe's draws (the values the
  probe took are the ones LET reads).
- `tests/engine/test_letProbeDrawsHeld.ts`: the engine cases, the shapes left out pinned at main's answers, and the pure
  rules in both directions. Reverting the hook, the probe's reading on, the one-value mark, the table shape, the union
  gate, the missing-sheet veto or the passed bindings each turns a test red.
