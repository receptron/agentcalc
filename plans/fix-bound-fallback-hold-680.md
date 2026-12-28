# Fix: a bound or invoked FILTER or XLOOKUP holds its drawing fallback (#680, seventh step, second part)

## Problem

The cell's own formula holds the drawing fallback of a FILTER or XLOOKUP unread (filterOccurrences.ts), but the same
call bound by `LET`, or written as the body of a LAMBDA a helper invokes, drew it whether or not the call read it:

- `SUM(MAP({1,2},LAMBDA(v,XLOOKUP(v,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))))` drew for the hit as well as the miss (2 / 2);
- `LAMBDA(x,y,x+x+y)(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)),RAND())`, which step 7 writes as a `LET`, and the
  explicit `LET` drew the unused fallback at binding, so `y` took the second draw (2.8 / 2).

## Design (the #680 consult's step 7: "allocate body occurrences at invocation, with a fresh invocation scope")

- `functions/let-lambda.ts`, `readWithFallbacksHeld`: a text read whole, whose held forms `heldOccurrences` finds, is
  read with those fallbacks held, in a holding scope open for that read alone, as `answeredEarly` reads the cell's own
  formula. Two places read a text whole:
  - a `LET` binding (`heldFallbackBinding`): bound to the one reference it answers (`boundReference`), else its value,
    both read inside the scope, so a fallback is resolved at most once;
  - a LAMBDA body at one invocation by a helper (`readInvocation` in `functionArgument`): each invocation has its own
    scope, so two misses draw twice and a hit draws nothing.
  - the held references resolve with the evaluator's context the call is read in (`FunctionContext.evaluatorContext`),
    so a whole row or column is bounded to the sheet and a defined name is read, as the cell's own formula resolves them.
- `filterOccurrences.ts`: a lookup key may also be written with a held value call (`LET.VALUE(n)`) standing for one
  value that is no error, which is how a helper hands an element and a `LET` a bound scalar. It reads as the number 0
  for `WRITTEN_KEY`, so `v*1+0` is a written key too; the cell's own formula never passes the predicate, so it reads as before.
- Names a `LET` rebinds are written out before the binding text is read (`substituteNames` writes a bound LAMBDA's
  call in place), so a rebound `OFFSET` never reaches the held grammar.

## Decision

- A `LET` bound to a lookup whose held fallback is read binds the reference it names: `LET(x,XLOOKUP(99,…,OFFSET(A1,
RAND(),0)),ISREF(x))` is TRUE, as the cell's `ISREF(XLOOKUP(…))` is (main bound its value, FALSE).

## Left out

- A body or binding that is not one of the held forms around the call (`a+XLOOKUP(…)` in REDUCE), a key bound to a
  table (a BYROW row, one cell included), and an inline LAMBDA call written into the formula
  rather than bound, read as before.
- The own-cell retry of a drawn reference is step 8.

## Tests

- `tests/engine/test_boundFallbackHeld.ts`: the handoff rows, independent misses, the bound reference, the shapes left
  as before, and generated checks that a `LET` binding and a MAP invocation read as the same text written as the
  cell's formula. Rerun a seed with `BOUND_FALLBACK_SEED=<seed>`.
