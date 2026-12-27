# Fix: LET decides a drawn choice of a union or a function once, in its binding's turn (#755)

## Problem

A LET name bound to a choice whose decider draws and which may answer a union or a function was not decided in its
binding's turn:

- a choice that may answer a union (`LET(x,IF(RAND()<0.5,1,(A1,B1)),…)`) was probed for the union with one draw and
  then evaluated again with another;
- a choice among functions (`LET(x,CHOOSE(1+RAND(),1,SUM),…)`) was bound as written, so its decider drew where the
  name was read, after later bindings had drawn, or not at all where the name was never read.

The same choices written inline answer as the decider evaluated once, in written order.

## Fix

`bindingFor` (let-lambda.ts) routes such a binding through `drawnChoiceBinding`: where the text may answer a union or
a function, draws, is an IF, IFS, CHOOSE or SWITCH, and only its first argument (the decider) draws, the decider is
evaluated and held in the binding's turn, and the choice with it held is bound as before (union, reference, function
or value). The name then answers as `LET(c,decider,x,choice(c,…),…)`.

What is PERMITTED to change: only a binding meeting every condition above. Any other text binds as before.

## Left out

A choice whose branches draw too (`IF(RAND()<0.5,RAND(),(A1,B1))`) binds as before.

## Tests

`tests/engine/test_letDrawnChoiceBinding.ts` pins the issue's formulas and the inline forms, and generates drawn
choices, deciders, calculations and scripts, each against the decider bound by a name of its own just before it.
`test_drawnDecisionHeld.ts`: an unread function choice now draws once, as every binding is evaluated in its turn.

## Compared with main

A throwaway old-against-new run over choices × deciders (drawing and not) × calculations × scripts differed only where
the decider draws, and there each new answer and draw count equals main's for the decider bound by its own name.
