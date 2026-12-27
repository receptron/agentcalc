# fix: a LET the union reading probes draws its leading direct draws once (part of #695)

## Finding

`=SUM(LET(v,RAND(),IF(TRUE,SUM((A1,B1))*v,(A1,B1))))` drew v twice and answered from the second draw. Before the
formula is evaluated, the union reading (`spreadUnionArguments`, evaluator.ts) asks `chosenAnswer` whether each whole
argument holding a union answers one; for a LET that may (`mayAnswerUnion`), `letCalculation` evaluates its bindings in
order and writes their values in. Where the calculation then answers no union, the probe's values are dropped and LET
evaluates its bindings again. #773 gated the probe on the text; this is the probe that runs and misses.

## Fix

Carry the probe's draws to the evaluation by holding them, as LET itself holds a binding's value (`LET.VALUE(n)`):

- `letWithLeadingDrawsHeld` (letDrawsHeld.ts, pure): a LET's leading run of bindings, as PERMITTED forms, each naming
  no earlier binding of the LET: a direct draw (`isDirectDraw`, heldDecisions.ts: RAND, RANDBETWEEN or RANDARRAY whose
  arguments draw nothing and name no sampler, which draws from the cell's stream), held and written as its held value; a reference or a union as written, which the probe and
  LET both read on past without evaluating, left as written. The run stops at anything else (a LAMBDA, a binding naming
  an earlier one), and after a draw the probe does not write in as LET reads it (an error, or a table, which the probe
  writes in as one value). Since no earlier name is written into a later binding, the probe's and LET's different ways
  of writing a bound name in (a reference bracketed or not, a LAMBDA's captured names, a name shadowing a function)
  never reach a held draw. `bindsDrawFirst` is the same walk with nothing held.
- `withLetProbesHolding` (decisionsHeld.ts), called from `evaluateNamed` where the union reading runs, after the
  formula's references are resolved: where an asked LET may answer a union and binds a draw first, the union reading's
  answer holds that LET's run as it reaches the LET, in the order it asks, then asks the probe about the LET with the
  draws held; where the probe answers no union, the LET is written with its held values. Each draw is evaluated as LET
  evaluates a binding (a table of one cell stays a table) and held with its text, so it keeps LET's one-value mark. The
  values stay held until the formula is evaluated. A cell whose formula may fail on a missing sheet keeps its reading
  (`mayHoldDecisions`).
- `evaluateNamed` is split at the union reading (`evaluateReferenced`), so the evaluation can run inside the holding.

The probe and LET then read the held value; the draw is taken where the probe took it on main.

## Left out (still under #695)

- A draw after a binding the run stops at (`LET(x,INDEX(A1:B1,1,2),v,RAND(),…)`), and a binding that draws inside an
  expression (`RAND()*2`): holding them would need the probe's evaluation of a binding shared with LET's.
- A LAMBDA binding, and any binding naming an earlier one (`s,r`, `w,RANDBETWEEN(1,v)`): the probe and LET write
  bound names in differently, so the run stops there. This rejects safe shapes on purpose; they keep main's reading.
- A LET probed as a binding's value (`LET(t,LET(v,RAND(),IF(TRUE,v,(A1,B1))),t)`, let-lambda.ts) or chosen inside
  another choice (`SUM(IF(TRUE,LET(…),0))`).

## Checked

- Old (main) beside new over generated readers × LET bindings × calculations, RAND and RANDARRAY scripted, blank cells included (harness in
  the session scratchpad, not committed as half of it is main's code): every answer either equals main's with the same
  draws, or takes fewer draws and equals main's answer when main's script repeats the probe's draws. And over generated
  prefixes (a draw, a draw in a range's end, OFFSET, another reader) × two LETs × outer shapes where every LET answers
  a union on its probe, so main draws each binding once: every answer and draw count equals main's.
- `tests/engine/test_letProbeDrawsHeld.ts`: the engine cases, the order across LETs and against reference resolution,
  the shapes left out pinned at main's answers, and the pure rules in both directions. Reverting the hook, the probe's
  reading on, the table stop, the stop at a name of an earlier binding, the stop at a LAMBDA, the passed reference or union, the probe of the held LET, the shaped value, the one-value mark, the union
  gate or the missing-sheet veto each turns a test red.
- An Analysis ToolPak call given such a LET and a logical (`EDATE(LET(f,RAND(),IF(FALSE,(A1,B1),INT(f*100))),TRUE)`)
  now refuses the logical as with the value written in; #708 had pinned main's reading for it as left out, and that pin
  is split in `tests/engine/test_toolpakLogicalAfterDraw.ts`.
- Too many arguments to OFFSET with a drawing LET (`=SUM(OFFSET(A1,0,0,1,1,LET(v,RAND(),IF(TRUE,1,(A1,B1)))))`) now
  reads as it does with the value written in (#VALUE!); main failed (#ERROR!) only where that argument draws.
