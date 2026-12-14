# Bound words looked up by own key only (#40)

`"constructor"` and `"__proto__"` written as a LINPROG / MILP bound answered #NUM!, and as a MINIMIZE or
INTEGRATE bound or limit they were taken as a number of their own, where any other unknown word is #VALUE!.

## Cause

The table of infinity words was a plain object literal, looked up by the user's text. An inherited property
whose name is already lowercase (`constructor`, `__proto__`) survived `.toLowerCase()` and was found.

## Fix

- `src/engine/functions/infinite-words.ts`: one `Map` of the words and `infiniteWord(text)`, pure.
- The three readers use it: `boundValue` (LINPROG, MILP), MINIMIZE's `boundCell`, and the calculus functions'
  `limitArg`, which had its own copy of the table.

## Tests

- `tests/engine/test_infiniteWords.ts`: the words in any case and spacing; every other text, inherited names
  included, finds nothing.
- The functions: `"constructor"` / `"__proto__"` are #VALUE! as a lower and as an upper bound or limit.
