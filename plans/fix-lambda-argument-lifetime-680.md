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
  in for its parameter. The contract is the same arguments bound by `LET`; for a draw answering one number that is the
  call with the number written in, the oracle the generated test uses. Each part answers a class of review findings:
  - the call is the whole text it is read in (`isWholeText`), so no caller (an operator, a criteria or range reader,
    `INDEX`, a spill around it) reads the LET written for it. The rewrite is opt-in (`bindsDraws`), set only where that
    text is known: the inline pass of the cell's own formula (never of a part of it evaluated alone, such as a deferred
    call), with a nested `LET`/`LAMBDA` left unchanged keeping its spelling so the formula stays the cell's own, a `LET`'s own value and calculation arguments where that `LET` is the
    cell's whole formula (a caller such as `SUMIF` reads a `LET` handed to it again), and a defined name written into
    the formula itself. A call inside another call's arguments, a nested `LET`/`LAMBDA`, or a name's
    definition reads as before;
  - every argument that draws calls RAND, RANDBETWEEN, RANDARRAY or a sampler outside its literals (read with the
    text's own quote rule), names only on-grid cells, ranges, sheets, logicals and the functions it calls, and is one
    whole drawing `OFFSET` `isHeldReference` permits or answers a value (an operator outside its brackets, or a call of
    a listed value function); one that is not makes the whole call read as before, so no draw moves out of turn;
  - the body calls no function and names only its parameters and cells (`calculatesOver`), so it holds no lazy argument,
    no draw of its own and no scope; it answers a number (an arithmetic operator other than a leading `+` outside its
    brackets, no `&`, comparison or union comma there); and each bound parameter sits beside value operators, ends or grouping
    brackets (`inOperandPlaces`), never a reference operator;
  - at most as many drawing arguments as one LET takes names; no two parameters named alike; no argument naming a
    parameter;
  - the formula, or the `LET` around the call, binds no name `LET` or a drawing function's.
- `functions/let-lambda.ts`: a `LET` binding one whole drawing `OFFSET` `isHeldReference` permits binds the reference
  it resolves to once (`resolvedHeldReference`): the cell or bounded range, or the error code; a whole row or column
  binds its value. An `INDIRECT`, or a range joined to an `OFFSET`, is bound by value as before.

## Decision

- An argument that draws is drawn even where the body never reads it, as `LET(x,RAND(),1)` draws. Codex accepted this
  as the engine's LET contract (round 1).

## Left out (later parts of step 7)

- A helper's invocation (`MAP`, `BYROW`, `REDUCE` …) holding a fallback of its own body:
  `SUM(MAP({1,2},LAMBDA(v,XLOOKUP(v,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))))` still draws on the hit.
- Every shape the rule refuses reads as before, some of them rightly bindable: a call inside a larger formula, a body
  calling a function or answering a logical or text, an argument that may answer a reference outside the grammar
  (`XLOOKUP`, `INDEX`, `INDIRECT`, unions) or names a bound name (a recursive call's `n-1+RAND()`), a function handed
  by name (`REDUCE(1,{1},RANDBETWEEN)`), and the earlier argument of a curried call. The curried call's last
  invocation, once the LAMBDA it answers is the whole text, binds as any call does
  (`LAMBDA(t,LAMBDA(x,t+x+x))(1)(RAND())` draws once).

## Compatibility change beyond LAMBDA calls

- A nested `LET`/`LAMBDA` that defined-name substitution leaves unchanged keeps its written slice. On main it was
  rejoined with comma-spaces, so a compact formula whose scope shadows a defined name lost its cell's-own-formula
  reading while the spaced spelling kept it: the range settlement after a draw (`rangeSettlement.ts`,
  `earlierScalarDraws.ts`) and the deferred range reading (`rangeArguments.ts`) now read the compact spelling as they
  read the spaced one and the formula with no such name. Pinned with named-workbook rows in the test.

## Deferred, settled with Codex in review

- A drawn reference landing on the formula's own cell: the retry reads it as the explicit `LET` already does on main
  (`LET(a,OFFSET(A1,RAND()*40,0),a+0)` in A13); step 8 (the own cell) fixes `LET` and `LAMBDA` alike.
- A bound `FILTER` or lookup whose unselected fallback draws: drawn once at binding, as the explicit `LET` already
  draws it; holding bound arguments' fallbacks is step 7b, with the helper (`MAP`) invocations.

## Tests

- `tests/engine/test_lambdaArgumentDrawnOnce.ts`: inline, `LET`-bound and defined-name calls (a cell-form literal too),
  references kept, the draw order, the LET size limit, the shapes left as before, the `LET` reference binding, and a
  generated comparison against the call with each drawing argument drawn first and written in as its number. Rerun a
  seed with `LAMBDA_DRAW_SEED=<seed>`.
