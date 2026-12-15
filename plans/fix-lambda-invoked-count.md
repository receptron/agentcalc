# fix: a LAMBDA with more parameters than LAMBDA takes is #VALUE! wherever a formula writes it (#21)

## Problem

LAMBDA was registered with at most 254 arguments, so `=LAMBDA(v_1, …, v_254, v_1)` written alone was refused by the
registry's count check (`#ERROR!`). But a LAMBDA called where it is written, `=LAMBDA(…)(…)`, or through a name, is
inlined into its body as text (`nameBinding.ts`). The array helpers (MAP, BYROW, …), the symbolic functions
(DERIV.TEXT, …) and the information functions (TYPE, ISERROR, …) read it without evaluating it. None of those paths
went through the registry, so they answered.

## Fix

Excel documents the rule: LAMBDA takes 253 parameters, and one written with more is `#VALUE!`.

- `LAMBDA_MOST_PARAMETERS` and the pure `exceedsLambdaParameters` (`lambdaParameters.ts`) hold the limit.
- `inlineLambdaCalls`, which every formula passes through before anything else reads it, first writes each such
  LAMBDA, with the call written right after it, as `(#VALUE!)`. Every reader then sees an error value, not a LAMBDA,
  and the call's arguments are never read. The LAMBDAs are found in one pass with a stack of open brackets, quotes
  skipped, so nested or side-by-side LAMBDAs are read once each. Its count is read before its parameter names, and a
  LAMBDA whose last argument is empty is left to answer `#CALC!` for its missing calculation.
- Every call refused, for its count or its parameters, is written `(#VALUE!)`, bracketed: a call that follows it calls
  the error and answers `#VALUE!`, rather than breaking the formula or answering its arguments' errors.
- Each call the inlining writes out is refused the same way, together with the call written right after it, since the
  arguments written in can make a LAMBDA the formula did not hold (`LAMBDA(fn, fn(…))(LAMBDA)`). This runs on the
  formula as the evaluator reads it, never on a workbook name's raw text, whose quotes are still Excel's. A call that answers the refusal takes the call written after it too, as a called #VALUE! answers #VALUE! on main, so that call's arguments are never read.
- A workbook name's LAMBDA is written in by its call (`F(5)`) when the names are expanded, before the formula reaches
  that step, so `inlinedCall` also refuses such a LAMBDA.
- LAMBDA's registered maximum stays 254, which is what `describeFunction` reports. The rewrite turns any LAMBDA past
  it into `#VALUE!` before the registry reads the call.

## Why one rewrite, not a check per reader

Review found three readers that took such a LAMBDA before any count check: inlining, the IF and CHOOSE choice
classifier, and the information functions. Each was fixed where it read. Writing the LAMBDA as `#VALUE!` before
any reader sees it covers readers nobody has listed. It is also what Excel's documentation describes: the LAMBDA is
the error.

## Scope

- A LAMBDA a formula writes, and a workbook name's LAMBDA. Text in quotes is left alone.
- Not changed: at or below the limit, a LAMBDA with a line break before its calculation is `#ERROR!` written alone or
  given to MAP, as on main (the evaluator's simple-call pattern does not cross a line). Above the limit it is `#VALUE!`.
- The quote scanner in `nameBinding.ts` stepped by code point where its callers index by UTF-16 unit, so after a
  text holding an emoji it read the formula at the wrong position: the rewrite could miss a LAMBDA, or rewrite one
  inside a text. It now steps by UTF-16 unit, which also makes a LAMBDA call after such a text answer instead of
  `#CALC!`. The other scanners with the same pattern are #158.

## Verification

- Tests (`tests/engine/test_lambdaArgumentCount.ts`), with the limit written as 253 rather than read from the code:
  - At 254 and 255 parameters, with optional, required and invalid names, every way of writing, calling or reading
    it is `#VALUE!`, through a workbook name as well.
  - Where it is inspected, caught or left unchosen, it answers what a `#VALUE!` answers.
  - At 253, every form answers as before.
- `test_describeFunction.ts` pins LAMBDA's `maxArgs` at 254 and lists LAMBDA among the functions that check their
  own count.
- A probe over the same forms, naming kinds and counts, written in place and through a workbook name, against main
  differs only above the limit.
- Mutations: removing the rewrite or the `inlinedCall` guard, or moving the limit to 252 or 254, turns a test red.
- A backslash at the end of a text is read as an escape when defined names are expanded, on main as here: #159.
- A call after a call holding thousands of LAMBDAs exhausts the stack in the inlining step, on main as here: #160.
- A LAMBDA followed by a space and a bracket is not a call, at any count, as on main.
