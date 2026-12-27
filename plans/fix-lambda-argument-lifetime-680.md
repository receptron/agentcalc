# Fix: a LAMBDA call's drawing argument is drawn once (#680, seventh step, first part)

## Problem

A call of a LAMBDA wrote each argument's text in place of every use of its parameter, so an argument that draws was
drawn once per use: `LAMBDA(x,x+x)(RAND())` drew twice, and
`LAMBDA(x,x+x)(FILTER(A1:A2,A1:A2>99,OFFSET(A1,RAND()*2,0)))` read two different cells where the same formula bound by
`LET` reads one. A `LET` binding a drawing `OFFSET` or `INDIRECT` bound its value, not its reference:
`LET(a,OFFSET(A1,RAND(),0),ISREF(a))` was FALSE and `LET(a,OFFSET(A11,RAND(),0),PRODUCT(a,2))` 0.

## Design (the #680 consult's step 7: "allocate actual argument occurrences before substitution")

- `nameBinding.ts`: a LAMBDA call (inline, bound by `LET`, or a defined name) whose arguments call a drawing function
  (`drawingArgument.ts`: RAND, RANDBETWEEN, RANDARRAY and the samplers, outside literals) is written as a `LET`
  binding those arguments to their parameters, the other arguments written in as before. The arguments are drawn once,
  in the order written, before the body, as `LET` binds them.
- Left as before, where a `LET` would change what a name means: an argument naming one of the LAMBDA's parameters, a
  body that is itself a LAMBDA (a curried call), and an argument that is a LAMBDA (called anew at each use).
- `functions/let-lambda.ts`: a `LET` binding a drawing reference call `isHeldReference` permits binds the reference it
  resolves to once (`resolvedHeldReference`), or its error, so the LAMBDA's reference argument stays a reference.

## Decision

- An argument that draws is drawn even where the body never reads it, as `LET(x,RAND(),1)` draws. One pinned row
  (`LET(OFFSET,LAMBDA(x,y,z,7),…)` in `test_filterReferenceOccurrence.ts`) takes that draw now.

## Left out (later parts of step 7)

- A helper's invocation (`MAP`, `BYROW`, `REDUCE` …) holding a fallback of its own body:
  `SUM(MAP({1,2},LAMBDA(v,XLOOKUP(v,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))))` still draws on the hit.
- A curried call's drawing argument used twice (`LAMBDA(x,LAMBDA(y,x+x+y))(RAND())(1)`).

## Tests

- `tests/engine/test_lambdaArgumentDrawnOnce.ts`: inline, `LET`-bound and defined-name calls, references kept, the
  draw order, the shapes left as before, the `LET` reference binding, and a generated comparison against the call with
  each drawing argument drawn first and written in as its number. Rerun a seed with `LAMBDA_DRAW_SEED=<seed>`.
