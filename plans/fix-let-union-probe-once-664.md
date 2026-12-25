# fix: a LET evaluates a value writing a union it cannot answer once (#664)

## Finding

`bindingFor` (let-lambda.ts) probes a binding's value with `unionAnsweredBy` whenever its text writes a union
anywhere. The probe evaluates the value's conditions and LET bindings to find which argument it answers. When the
union sits inside another call, an operator, or only in a deciding argument (`LET(v,RAND()<0.5,SUM((A1,B1))*v)`), the
probe cannot find one, and the value is then evaluated again by `shapedValueOf`, so a draw in it is taken twice.

## Fix

`mayAnswerUnion` (unionReach.ts, pure) reads from the text alone whether a value may answer a union, and `bindingFor`
probes only where it holds. The rule lists what answers false, each form answering a value; everything else answers
true and is probed as before:

- an empty argument, or a single reference;
- a call of a built-in function no LET name shadows, other than IF, IFS, CHOOSE, SWITCH and LET (IFERROR and IFNA
  included, which `unionAnsweredBy` reads no union through);
- IF, IFS, CHOOSE or SWITCH whose every result argument is one of these, or a LET whose calculation is;
- a LET name whose value is (each asked once; no name is written in, so the work grows with the text);
- a literal, or an expression an arithmetic, comparison or `&` operator answers at its top level.

A name a LET binds is looked up before anything else. A LET binding a name that text written in for another name could
be captured by (one spelt as a function, LAMBDA or a logical value, or not plain ASCII) answers true and keeps the
probe, since the resolver writes names in as text. So `LET(t,LET(rate,RAND(),SUM((A1,B1))*rate),t)` still draws
twice; #664 stays open for that. A reading that visits more than a fixed number of texts (each bracket stripped counts) answers true and keeps the
probe, and so does one that throws, rather than exhausting the stack.

## Left out

The same probe-then-evaluate happens where the evaluator spreads a union argument (`spreadUnionArguments →
chosenAnswer`) and where `chosenAnswer` recurses into a chosen LET or `bindingOf` probes a binding. Those paths are
#695, and gating them touches every caller of `chosenAnswer`. A probe that runs and misses still takes its draws.

## Verification

- `tests/engine/test_letUnionProbeOnce.ts`: the issue's rows, a union only in a deciding argument, and a LAMBDA
  called inside a function's arguments or an operator draw once with RAND scripted; unions a value can answer are
  still bound, a union of a chosen union and another area and a LAMBDA bound to each chooser's name included. Over a
  generated grid every text where `unionAnsweredBy` finds a union has `mayAnswerUnion` true; named texts pin both
  directions; a LET of sixty doubling names is read without writing them in.
- Old against new over generated formulas with no draw, each text as a LET binding read by eight consumers and as a
  LET given whole to them: every answer is the same.
