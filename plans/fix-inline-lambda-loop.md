# Fix: a call after a call holding thousands of LAMBDAs exhausts the stack (#160)

## Problem

`inlinedFrom` in `src/engine/nameBinding.ts` recursed once per LAMBDA it passed over. A call whose arguments hold
thousands of LAMBDAs, inlined after another call, overflowed the stack: `=LAMBDA(x,x)(1,2)(LAMBDA(1)+…)` answered
`#ERROR!`, which IFERROR could not catch, where it should be the call's `#VALUE!`.

## Change

- `inlinedFrom` loops over `inlinedStep`, which inlines the first LAMBDA from a position if it is called and says
  where to look next. The step is the old function's body with each recursive call turned into a returned state, so
  the text is rewritten in the same order as before. This is the shape `unbracketCalledLambdas` already has.
- No other function in `nameBinding.ts` or `boundNames.ts` calls itself.

## Out of scope

- Inlining time grows with the square of the formula's length, before and after this change, and so does reading a
  formula with no call at all. Worth its own issue.

## Tests

- `tests/engine/test_inlineManyLambdas.ts`: more LAMBDAs than a default Node stack has frames before a call are
  inlined; at the formula level the call's `#VALUE!` is caught by IFERROR, and calls taking the LAMBDAs as an
  argument answer.
- Differential run (old `inlinedFrom` beside the new one over generated formulas with nested, bracketed, quoted and
  wrong-count LAMBDA calls): identical text for every input.
