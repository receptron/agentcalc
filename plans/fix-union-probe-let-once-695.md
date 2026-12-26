# fix: a LET read for a union it cannot answer evaluates its bindings once (part of #695)

## Finding

Where the evaluator spreads a union argument (`spreadUnionArguments → chosenAnswer`), a LET written as a reader's
argument, or chosen by an IF, IFS, CHOOSE or SWITCH there, is read for the union it answers: `letCalculation`
evaluates each binding to write it in. When the LET can answer only a value, nothing is found and the LET is then
evaluated where it stands, so a draw in a binding is taken twice. `bindingOf` does the same for a binding whose value is
a choice answering only values, and `bindingFor` (let-lambda.ts) for an outer LET binding such a LET.

## Rule

What is PERMITTED, all else as before: `chosenAnswer` reads a LET for a union only where the `mayAnswer` it is given
holds for its text, and `bindingOf` probes a binding for a union only where it holds. `mayAnswer` defaults to always,
and the evaluator and `bindingFor` pass `mayAnswerUnion` (unionReach.ts, #664), which answers false only for text that
answers a value. Where it is false the probe could have found no union, so with RAND answering one value only the
draws change. With RAND scripted, the answer is the one the single draw picks, so a later draw may now be taken
where the probe's draw had taken another branch.

## Left out

A probe that runs and misses still takes its draws where a union is reachable
(`=SUM(LET(v,RAND(),IF(TRUE,SUM((A1,B1))*v,(A1,B1))))` draws twice), so #695 stays open.

## Verification

- `tests/engine/test_unionProbeLetOnce.ts`: the issue's rows, and a LET as a range operand, draw once with RAND scripted and answer from that draw;
  AGGREGATE's k answers as the drawn area's values written in place; a LET that can answer a union still does;
  `chosenAnswer` with and without the reach, both directions.
- Each source part reverted alone turns a test red.
- Old (main) and new compared over generated choices, LETs and readers, with RAND answering one value throughout: no
  answer differs, and draws differ only by being fewer.
