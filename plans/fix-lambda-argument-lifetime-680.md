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
- `drawingArgument.ts` (pure), permitted and nothing else, so the LET reads as the call with the drawn value written
  in for its parameter (the oracle the generated test uses):
  - the argument calls RAND, RANDBETWEEN, RANDARRAY or a sampler outside its literals (read with the text's own quote
    rule), names only cells, ranges, sheets, logicals and the functions it calls (so no scope can rebind what it reads
    once it moves into the LET), and is a drawing reference `isHeldReference` permits or answers a value
    (`answersValue`: an operator outside its brackets, or a call of a listed value function);
  - the body answers a number (an arithmetic operator other than a leading `+` outside its brackets and no `&` or
    comparison there), so a caller
    such as `SUM` reads the LET's answer as it reads the expression, and uses each bound parameter only beside value
    operators, ends or grouping brackets (`inOperandPlaces`), so no function or reference operator reads the bound name;
  - at most as many drawing arguments as one LET takes names; no two parameters named alike; no argument naming a
    parameter;
  - the call stands where its caller reads it as a value: an operand of a value operator, or the whole of the text it
    is written in (`inOperandSpan`). The rewrite is opt-in (`bindsDraws`), set only where that text is known: the
    formula's own inline pass, a `LET`'s own value and calculation arguments, and a defined name written into the
    formula itself; a call inside a nested `LET`/`LAMBDA`, or inside a name's definition, reads as before;
  - every argument that draws is one it can bind, so no draw moves out of the written order;
  - the body binds no names (no `LET` or `LAMBDA`), so a moved argument's calls keep their callee;
  - the formula, or the `LET` around the call, binds no name `LET` or a drawing function's.
- `functions/let-lambda.ts`: a `LET` binding a drawing `OFFSET` `isHeldReference` permits binds the reference it
  resolves to once (`resolvedHeldReference`): the cell or bounded range, or the error code; any other reference (a
  whole row or column) binds its value. An `INDIRECT` is bound by value as before, since its text may name a whole row,
  which the held resolution does not read.

## Decision

- An argument that draws is drawn even where the body never reads it, as `LET(x,RAND(),1)` draws. Codex accepted this
  as the engine's LET contract (round 1).

## Left out (later parts of step 7)

- A helper's invocation (`MAP`, `BYROW`, `REDUCE` …) holding a fallback of its own body:
  `SUM(MAP({1,2},LAMBDA(v,XLOOKUP(v,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))))` still draws on the hit.
- Every shape the rule refuses reads as before, some of them rightly bindable: a parameter read by a function
  (`SUM(x)`, `ROW(x)`, `ISREF(x)`), a body answering a logical or text, an argument that may answer a reference outside
  the grammar (`XLOOKUP`, `INDEX`, `CHOOSE`, `IF`, unions) or names a bound name (a recursive call's `n-1+RAND()`), a
  function handed by name (`REDUCE(1,{1},RANDBETWEEN)`), and a curried call.

## Tests

- `tests/engine/test_lambdaArgumentDrawnOnce.ts`: inline, `LET`-bound and defined-name calls (a cell-form literal too),
  references kept, the draw order, the LET size limit, the shapes left as before, the `LET` reference binding, and a
  generated comparison against the call with each drawing argument drawn first and written in as its number. Rerun a
  seed with `LAMBDA_DRAW_SEED=<seed>`.
