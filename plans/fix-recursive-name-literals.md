# A recursive named LAMBDA reads its quoted text at every level (#232)

## Problem

A named LAMBDA that calls itself is written out one level per evaluation, at run time: `evaluateKeepingBlanks`
(`evaluator.ts`) calls `withDefinedNames` on the formula as the evaluator holds it, which is already in the evaluator's
form (`\` escapes the next character). `expandedDefinition` (`definedNameExpansion.ts`) wrote the definition into that
text as the cell wrote it (a quote written twice stands for one, `\` is a character). From depth 1 on, its quoted
text was misread: `Rdd(1)` with `"a""b"` answered `"a""b"`, `Ree(1)` with `"a\b"` answered `ab`, and `Raa(1)` with
`"a\"` answered `#NAME?`. Depth 0 was right, because there the definition is written in before the whole formula is
put in the evaluator's form.

## Fix

The expansion carries the form of the text it writes into as a `TextForm` (`stringLiterals.ts`): the rule for where
quoted text ends, paired with how text written as a cell writes it is put in that form. `CELL_FORM` leaves it as it
is; `EVALUATOR_FORM` applies `internalLiterals`. `expandedDefinition` puts each definition in the form first, so every
name a definition uses, at any depth, is written in the same form as the text around it.

Callers:

- `calculator.ts` expands a cell's formula as written: `CELL_FORM`, as before.
- `evaluator.ts` (the run-time expansion) and `referenceCalls.ts` (INDIRECT's defined name) use the default,
  `EVALUATOR_FORM`. INDIRECT keeps a definition only when it is a sole reference, which holds no quoted text, and an
  apostrophe-quoted sheet name is left as it is by `internalLiterals`, so its answers do not change.
- `isCircularName` expands a definition as a cell writes it: `CELL_FORM`.

## Tests

`tests/engine/test_recursiveNameLiterals.ts`: the issue's three names at depths 0 to 3; a name that is no LAMBDA, and a
LAMBDA quoting a bracket and a comma, each reached from inside the recursion; and a generated check of a recursive
LAMBDA around quoted text made of quotes, `\`, brackets, commas, apostrophes and the parameter's and the name's
spellings, which answers the text's contents at every depth. Rerun with `RECURSIVE_NAME_SEED=<seed>`. On main the
cases from depth 1 on fail.
