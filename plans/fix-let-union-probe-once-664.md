# fix: a LET evaluates a value writing a union it cannot answer once (#664)

## Finding

`bindingFor` (let-lambda.ts) probes a binding's value with `unionAnsweredBy` whenever its text writes a union
anywhere. The probe evaluates the value's conditions and LET bindings to find which argument it answers. When the
union sits inside another call, an operator, or only in a deciding argument (`LET(v,RAND()<0.5,SUM((A1,B1))*v)`), the
probe cannot find one, and the value is then evaluated again by `shapedValueOf`, so a draw in it is taken twice. The
evaluator's union spread (`spreadUnionArguments`) asks the same of a LET given whole to a function reading unions
(`SUM(LET(…))`), and calculates the LET again on a miss.

## Fix

`mayAnswerUnion` (unionReach.ts, pure) reads from the text alone whether a value may answer a union. It is true for a
union written, a bracketed list of several pieces (`(u,C1)`), a result argument of IF, IFS, CHOOSE or SWITCH that may,
a LET's calculation that may, a name a LET binds to a value that may (asked once per name) or bound nowhere in the
text, and a call of a name a LET binds or no built-in function has. Everything else is false, IFERROR and IFNA
included. It writes no name in, so its work grows with the text. `bindingFor` probes only where it holds, and the
evaluator's union spread skips a LET where it does not.

It is meant to be true wherever `unionAnsweredBy` can find a union; the generated property below checks that, and
anything outside the forms it lists may still be probed (false positives only cost the old probe).

## Verification

- `tests/engine/test_letUnionProbeOnce.ts`: the issue's rows, a union only in a deciding argument, and LETs given
  whole to SUM and AREAS draw once with RAND scripted; unions a value can answer are still bound, a union of a chosen
  union and another area included. Over a generated grid (leaves inside two levels of wrappers) every text where
  `unionAnsweredBy` finds a union has `mayAnswerUnion` true, and named texts pin both directions. A LET of sixty
  names each doubling the one before is read without writing them in.
- Old against new over generated formulas with no draw, each text as a LET binding read by eight consumers and as a
  LET given whole to them: every answer is the same.
