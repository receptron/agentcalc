# fix: a LET binding evaluates a value that writes a union it cannot answer once (#664)

## Finding

`bindingFor` (let-lambda.ts) probes a binding's value with `unionAnsweredBy` whenever its text writes a union
anywhere. The probe evaluates the value's conditions and LET bindings to find which argument it answers. When the
union sits inside another call or an operator (`LET(v,RAND()<0.5,SUM((A1,B1))*v)`), the probe can never find it, and
the value is then evaluated again by `shapedValueOf`, so a draw in it is taken twice.

## Fix

`mayAnswerUnion` (unionReach.ts, pure) reads from the text alone whether some argument of an IF, IFS, CHOOSE, SWITCH or
LET chain, through any nesting, is a union as written; a LET's names are written in as their values' text and a LAMBDA
as a LAMBDA. `unionAnsweredBy` can only find a union where this holds, so the probe now runs only there.

## Verification

- `tests/engine/test_letUnionProbeOnce.ts`: the issue's rows draw once (scripted draws); a union the value can answer
  is still bound, drawn once. Over a generated grid of leaves inside two levels of wrappers, every text where
  `unionAnsweredBy` finds a union has `mayAnswerUnion` true; named texts pin both directions.
- Old against new, over generated `LET(x,<text>,<consumer>)` formulas (leaves × two levels of wrappers × consumers
  reading the value, its areas, rows and reference), with no draw: every answer is the same.
