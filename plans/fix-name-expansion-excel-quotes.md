# Fix: expand defined names in a cell's formula with Excel's quote rule (#159)

## Problem

`withDefinedNames` writes a workbook's defined names into a cell's formula before the formula is put in the evaluator's
form (`calculator.ts`, before `readAsExcel` and `internalLiterals`). The scanning in `nameBinding.ts` that skips quoted
text used `endOfStringLiteral`, the evaluator's rule, where `\` escapes the next character. On Excel text a `\` before a
closing quote kept the text open, so a name written inside a later string literal was expanded:
`=F(1)&"a\"&" F(5) "` answered `42a\ (42) ` instead of `42a\ F(5) `.

## Change

- `stringLiterals.ts` names the two rules: `EVALUATOR_QUOTES` (the evaluator's form, as before) and `EXCEL_QUOTES`
  (a cell's formula: a quote written twice stands for one, `\` is ordinary; `'…'` by the apostrophe rule).
- `nameBinding.ts` takes the rule as a parameter wherever it skips quoted text (`findOutsideQuotes`, `endOfBracket`,
  `splitArguments`, `writtenLambda`, `parseLambda`, `substituteName(s)` and what they call, `stripOuterParens`
  included), defaulting to `EVALUATOR_QUOTES`, so every caller in the evaluator reads as before.
- `outerParens.ts`: `stripOuterParens` takes an optional rule; left out, it scans as before (`unquotedIndices`). Given the
  evaluator's rule it agrees with that scan (checked over generated text).
- `definedNameExpansion.ts` carries the rule through one expansion. `calculator.ts` expands a cell's formula with
  `EXCEL_QUOTES`; the circular-name check reads a definition, which is Excel text, with `EXCEL_QUOTES` (it decides from
  the names reached, which the rule does not change).

## Scope

- The expansion of a cell's formula, as written. Two other callers keep the evaluator's rule, the default: a named
  LAMBDA calling itself is expanded again at evaluation time (`evaluator.ts`) in a formula already in the evaluator's
  form, where a definition written in is still Excel text (#232); and INDIRECT (`referenceCalls.ts`) expands the text
  value it was given, a name or a reference rather than a formula, so quoted text in it is not expected.

## Tests

- `tests/engine/test_nameExpansionExcelQuotes.ts`: the issue's cases and their neighbours (a doubled quote, a LET, a
  LAMBDA's arguments, a name whose definition holds `\`; definitions whose quoted text holds a comma and the
  parameter's name, a LAMBDA in brackets called through LET, one Excel reads as an invalid parameter, a call of the
  name inside its own argument's text, a call through a parameter bound to a LAMBDA, a definition using another name
  outside and inside its quotes, a deferred call, and a LET inside a definition), and a generated property: writing every `\` as `/` in the
  formula and the definitions changes the answer only by the same swap. Rerun with `NAME_QUOTES_SEED=<seed>`.
- Removing the rule at one place at a time turns the test red on its assertions: `calculator.ts`; in
  `definedNameExpansion.ts` the definition's `parseLambda`, the expansion's `substituteNames` and the rule an inner
  definition inherits; in `nameBinding.ts` the inlined body and its arguments, a text-bound call's arguments, a nested
  LET or LAMBDA's arguments, `rewrittenCall`'s `endOfBracket` and `splitArguments`, `splitArguments`' nested
  brackets, `writtenLambda`'s closing bracket, `endOfVerbatim`, and `loneLambda`'s strip and LAMBDA check. Two places take brackets off a LAMBDA or an argument and give the same expression under either rule, so no
  answer can show them: `bracketedOnce`, and `loneLambda` in a deferred call.
- A differential against main over generated formulas: answers differ only for formulas or definitions holding `\`
  before a quote, and the property fails on main and holds here.
