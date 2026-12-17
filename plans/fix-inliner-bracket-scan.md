# Fix: a formula's LAMBDA inlining takes time growing with the square of its length (#224)

## Problem

`unbracketCalledLambdas`, which runs before every formula's LAMBDA calls are inlined, asks of each `(` whether it
groups an expression or holds a call's arguments (`isGroupingBracket`). It answered by testing the whole text before
the bracket against `CALLED_BRACKET`, a regex anchored only at its end (`[…]\s*$`). Such a regex is tried from every
start position, so each bracket costs time in proportion to the text before it, and a formula with many brackets costs
time growing with the square of its length. Any brackets do it, not only LAMBDAs: `ABS(1)+ABS(1)+…` grew the same way.

The issue guessed the inliner's rewriting at each LAMBDA; a CPU profile put almost all the time in this regex instead,
and the rewriting does not show.

## Change

- `nameCharacters.ts`: `characterBeforeSpaces(text, at)` reads back from `at`, past whitespace, to the whole character
  there. It looks at the characters it passes and no others.
- `nameBinding.ts`: `isGroupingBracket` tests that one character against `CALLS_A_BRACKET`, the same character class
  anchored at both ends.

## Scope

- Other readers test a regex against a prefix in the same way (`choiceRanges.ts` `CALL_NAME_BEFORE`, `evaluator.ts`
  `FOLLOWS_NAME`, `percentOperator.ts` `NAME_RUN` and `SIGNED_EXPONENT`). None showed in the profile of the issue's
  formulas after this change; they are left as they are.

## Tests

- `tests/engine/test_characterBeforeSpaces.ts`: at every position of generated text (names of several scripts, a
  surrogate pair and lone halves, the characters a call's bracket follows, whitespace of several kinds), the helper
  answers what the text before the position, trimmed, ends with. Pins of `unbracketCalledLambdas` after an operator,
  the start, a name with an ideographic space between, a name of another script and a closing bracket, each as main
  answers; and a formula of many uncalled LAMBDAs, inlined as written.
- The old regex on the prefix and the new test on one character were compared at every position of generated strings
  with no difference; the generator is not committed, the property test above is what stays.
