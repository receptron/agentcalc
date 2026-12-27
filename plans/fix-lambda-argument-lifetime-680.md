# Fix: a LAMBDA call's drawing argument is drawn once (#680, seventh step, first part)

## Problem

A call of a LAMBDA wrote each argument's text in place of every use of its parameter, so an argument that draws was
drawn once per use: `LAMBDA(x,x+x)(RAND())` drew twice, and
`LAMBDA(x,x+x)(FILTER(A1:A2,A1:A2>99,OFFSET(A1,RAND()*2,0)))` read two different cells where the same formula bound by
`LET` reads one. A `LET` binding a drawing `OFFSET` or `INDIRECT` bound its value, not its reference:
`LET(a,OFFSET(A1,RAND(),0),ISREF(a))` was FALSE and `LET(a,OFFSET(A11,RAND(),0),PRODUCT(a,2))` 0.

## Design (the #680 consult's step 7: "allocate actual argument occurrences before substitution")

- `nameBinding.ts`: a LAMBDA call (inline, bound by `LET`, or a defined name) is written as a `LET` binding its drawing
  arguments to their parameters, the other arguments written in as before, where `drawingArgument.ts` permits it. The
  arguments are then drawn once, in the order written, before the body, as `LET` binds them.
- `drawingArgument.ts` (pure), permitted and nothing else:
  - the argument calls RAND, RANDBETWEEN, RANDARRAY or a sampler outside its literals (read with the text's own quote
    rule), and is a drawing reference `isHeldReference` permits or answers a value (`answersValue`: an operator outside
    its brackets, a call of a listed value function, or a LET whose calculation answers one);
  - the body answers a value, as the caller reads the LET's answer as a value;
  - at most as many drawing arguments as one LET takes names;
  - no two parameters named alike, and no argument naming a parameter (a LET around the body would rebind it);
  - the formula (or the LET binding the LAMBDA, or the text a defined name is written into) binds no name `LET` or a
    drawing function's (`drawsAsWritten`), which would rebind the LET written or the draw read.
- `functions/let-lambda.ts`: a `LET` binding a drawing reference call `isHeldReference` permits binds the reference it
  resolves to once (`resolvedHeldReference`), or its error code, so the LAMBDA's reference argument stays a reference.

## Decision

- An argument that draws is drawn even where the body never reads it, as `LET(x,RAND(),1)` draws. Codex accepted this
  as the engine's LET contract (round 1).

## Left out (later parts of step 7)

- A helper's invocation (`MAP`, `BYROW`, `REDUCE` …) holding a fallback of its own body:
  `SUM(MAP({1,2},LAMBDA(v,XLOOKUP(v,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))))` still draws on the hit.
- Arguments or bodies that may answer a reference outside the grammar (`XLOOKUP`, `INDEX`, `CHOOSE`, `IF`, unions), a
  function handed by name (`REDUCE(1,{1},RANDBETWEEN)`), and a curried call: read as before.

## Tests

- `tests/engine/test_lambdaArgumentDrawnOnce.ts`: inline, `LET`-bound and defined-name calls (a cell-form literal too),
  references kept, the draw order, the LET size limit, the shapes left as before, the `LET` reference binding, and a
  generated comparison against the call with each drawing argument drawn first and written in as its number. Rerun a
  seed with `LAMBDA_DRAW_SEED=<seed>`.
