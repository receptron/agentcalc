# Fix: LET decides a drawn choice of a union or a function once, in its binding's turn (#755)

## Problem

A LET name bound to a choice whose decider draws and which may answer a union or a function was not decided in its
binding's turn:

- a choice that may answer a union (`LET(x,IF(RAND()<0.5,1,(A1,B1)),…)`) was probed for the union with one draw and
  then evaluated again with another;
- a choice among functions (`LET(x,CHOOSE(1+RAND(),1,SUM),…)`) was bound as written, so its decider drew where the
  name was read, after later bindings had drawn, or not at all where the name was never read.

The issue's two choices written inline answer as the decider evaluated once, in written order. Inline is not a general
oracle: AGGREGATE reads a drawn choice of a callable after its later draw (#598).

## Fix

`bindingFor` (let-lambda.ts) routes such a binding through `drawnChoiceBinding`. What is PERMITTED to change
(`drawnChoiceParts` in `drawnChoiceDecider.ts`, plus the checks beside it): decisions may be held (no missing-sheet
veto, `mayHoldDecisions`); the text writes a union it may answer, or chooses among functions; it is an IF or CHOOSE
written bare (no bracket around the call) and against its bracket; its first argument draws and reads nothing else (terms joined by binary operators, each term `RAND()`,
`RANDBETWEEN(a,b)` of two plain numbers or a plain number, with no brackets or signs, as `drawsOnlyNumbers` accepts); and every other
argument is an unsigned number, text or logical literal, a reference or union of
references, a function name (`answersAsWritten`), or a LAMBDA written whole, which is made and not run. There the decider is evaluated and held in the binding's turn, and the choice with it
held binds as before (union, reference, function or value). The name then answers as `LET(c,decider,x,choice(c,…),…)`.
Any other text binds as before. The rule lists what is permitted, so it also leaves some choices that would bind
alike (an answer `1+1`, a call that draws nothing) as before. It applies to the text LET binds, after the evaluator
has dropped a leading unary plus (`+IF(…)` binds as `IF(…)`).

## Left out

Every binding outside that shape reads as on main: IFS and SWITCH (a later test decides too), a decider reading a cell,
a name, a workbook function or a draw handed to a helper, an answer that is a call, a helper or a draw (`IF(RAND()<0.5,ABS,RAND())`, which draws
nothing while unread), a bracketed call (`(IF(…))`, whose bracket decides whether a function is handed on), a spaced call (`IF (…)`, #NAME?), and a formula vetoed for a missing sheet. A choice decided
by a LET call holding such a choice (`IF(LET(t,IF(RAND()<0.5,1,(A1,B1)),t),ABS,A1)`) has its inner binding decided once,
but the outer choice still reads its LET decider again (#693).
The equivalence holds for one evaluation of the binding. A reader that probes the LET in place first
(`SUM(LET(x,IF(RAND()<0.5,1,(A1,B1)),x))`) draws the decider in its probe and again in the binding, as on main (#693).

## Tests

`tests/engine/test_letDrawnChoiceBinding.ts` pins the issue's formulas and the inline forms, and generates drawn
choices, deciders, calculations and scripts, each against the decider bound by a name of its own just before it.
`test_drawnDecisionHeld.ts`: an unread function choice in the permitted shape now draws once, as `LET(x,RAND(),5)` does.
`test_letDrawnChoiceBinding.ts` also pins the shapes left out as main reads them, and `test_drawnChoiceDecider.ts` covers the permitted
deciders and calls in both directions.

## Compared with main

A throwaway old-against-new run over choices × deciders (drawing and not) × calculations × scripts differed only where
the decider draws, and there each new answer and draw count equals main's for the decider bound by its own name.
