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

- The expansion of a cell's formula, as written. The expansion at evaluation time (`evaluator.ts`, a named LAMBDA
  calling itself, and INDIRECT's text in `referenceCalls.ts`) runs on the evaluator's form and keeps its rule; a
  definition written into that form is still Excel text, which is #232.

## Tests

- `tests/engine/test_nameExpansionExcelQuotes.ts`: the issue's cases and their neighbours (a doubled quote, a LET, a
  LAMBDA's arguments, a name whose definition holds `\`; definitions whose quoted text holds a comma and the
  parameter's name, a LAMBDA in brackets called through LET, and one Excel reads as an invalid parameter), and a generated property: writing every `\` as `/` in the
  formula and the definitions changes the answer only by the same swap. Rerun with `NAME_QUOTES_SEED=<seed>`.
- Without the Excel rule in `calculator.ts`, or at any one handoff inside the expansion, the test fails on its
  assertions; the one exception is the brackets `bracketedOnce` takes off and puts back, which give the same expression
  under either rule.
- A differential against main over generated formulas: answers differ only for formulas or definitions holding `\`
  before a quote, and the property fails on main and holds here.
