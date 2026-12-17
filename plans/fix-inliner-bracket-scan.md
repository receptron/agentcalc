# Fix: a formula of many LAMBDAs takes time growing with the square of its length (#224)

## Problem

Two steps that every formula passes through before it is evaluated did work per bracket or per function value in
proportion to the whole text.

1. `unbracketCalledLambdas` (`nameBinding.ts`) asks of each `(` whether it groups an expression or holds a call's
   arguments (`isGroupingBracket`). It tested the whole text before the bracket against `CALLED_BRACKET`, a regex
   anchored only at its end (`[…]\s*$`), which is tried from every start position. Any brackets do it, not only
   LAMBDAs: `ABS(1)+ABS(1)+…` grew the same way.
2. `functionValueUsesWritten` (`functionValues.ts`), which writes a function value used as a value (an uncalled LAMBDA,
   a bare function name) as #VALUE!, did several lookups per value over every bracket or the whole prefix: the
   bracket opening at a place (`brackets.find`), the character before a span (`slice` and `trimEnd` of the prefix),
   the bracket around a span (filtering every bracket), the argument a span is (filtering the call's commas), whether
   a LET or LAMBDA binds a name (every bracket), the outermost spans (every pair), and the replacement (one slice of
   the whole text per span).

The issue guessed the inliner's rewriting at each LAMBDA; profiles put the time in these two steps instead.

## Change

- `nameCharacters.ts`: `endBeforeSpaces(text, at)` reads back over the whitespace ending at `at` and no further;
  `characterBeforeSpaces` is the whole character there.
- `nameBinding.ts`: `isGroupingBracket` tests that one character against `CALLS_A_BRACKET`, the same character class
  anchored at both ends.
- `functionValues.ts`: the scan records each bracket by where it opens, the innermost bracket around every position and
  the bracket holding each one. The bracket around a span and the brackets that may bind a name are found by walking
  out from the innermost one; the argument index by a binary search of the call's commas; the outermost spans by one
  sweep in order of start; the replacements in one pass. `previousNonSpace` uses `endBeforeSpaces`.

## Scope

- Other readers test a regex against a prefix in the same way (`choiceRanges.ts` `CALL_NAME_BEFORE`, `evaluator.ts`
  `FOLLOWS_NAME`, `percentOperator.ts` `NAME_RUN` and `SIGNED_EXPONENT`); none runs per bracket on this path.
- The call-site rewrites (`calledValuesWritten`) rescan the text after each rewrite, up to a fixed number of
  rewrites; nested grouping brackets around one value are still unwrapped one level at a time
  (`inlinedFrom`, `stripOuterParens`). Neither is the issue's shape; both are left as they are.

## Tests

- `tests/engine/test_characterBeforeSpaces.ts`: at every position of generated text, `characterBeforeSpaces` answers
  what the trimmed text before the position ends with, and `endBeforeSpaces` where that trimmed text ends. Pins of
  `unbracketCalledLambdas` after an operator, a comma, the start, a name, quotes and closing brackets, each as main
  answers.
- `tests/engine/test_functionValueSpans.ts`: pins for each lookup changed (nested uses, the argument a value is by its
  commas, a LET binding a name further out), each as main answers; the same answers for formulas of many function
  values side by side and as one call's arguments; and, on generated formulas, nothing left for a second pass.
- `tests/engine/test_inlineManyLambdas.ts`: the formula-level checks run at the count past the stack depth.
- The old and new code were compared on generated formula texts (`functionValueUsesWritten`, `calledValuesWritten`,
  `choosesCallables`, `inlineLambdaCalls`) with no difference, and mutants of each new lookup made that comparison
  and the new tests differ. The comparison is not committed; the tests above are what stays.
