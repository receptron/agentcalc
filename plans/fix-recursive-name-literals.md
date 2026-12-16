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

The expansion carries the form of the text it writes into as a `TextForm` (`textForm.ts`): where quoted text ends, how
the text cuts into tokens (`formulaTokens` for a cell's formula, `evaluatorFormTokens` for the evaluator's), and how text
written as a cell writes it is put in that form (`internalLiterals` for the evaluator's). `expandedDefinition` puts each
definition in the form of the text around it before writing it in, and every scan of that text (the names it uses, a
sheet's own calls qualified, the substitution) reads it in that form.

Callers:

- `calculator.ts` expands a cell's formula as written: `CELL_FORM`, as before.
- `evaluator.ts` (the run-time expansion) and `referenceCalls.ts` (INDIRECT's defined name) use the default,
  `EVALUATOR_FORM`. INDIRECT keeps a definition only when it is a sole reference, which holds no quoted text, and an
  apostrophe-quoted sheet name is left as it is by `internalLiterals`, so its answers do not change.
- `isCircularName` expands a definition as a cell writes it: `CELL_FORM`.

## Tests

`tests/engine/test_recursiveNameLiterals.ts`:

- the issue's three names at depths 0 to 3;
- a name that is no LAMBDA, a LAMBDA quoting a bracket and a comma, and a name after a quote written twice, each reached
  from inside the recursion;
- a sheet's own name and call inside quotes after a quote written twice, which stay text;
- a generated check of a recursive LAMBDA, workbook or sheet scoped, around quoted text made of quotes, `\`, brackets,
  commas, apostrophes and the names' spellings (plain, qualified and called), followed by a name it uses. It answers the
  text's contents and the name's value at every depth. Rerun with `RECURSIVE_NAME_SEED=<seed>`.

On main the recursive cases fail from depth 1 on, and the sheet's own name after a quote written twice is substituted
inside the text even at depth 0. With `EVALUATOR_FORM` cutting tokens as a cell does, the name-after-a-quote cases and
the generated check go red.
