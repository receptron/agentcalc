# Fix: group tests read a computed last argument once (#102)

## Problem

The group tests whose last argument may be an option word or a detail flag (`overGroupsWithWord` and
`withDetailFlag` in `src/engine/functions/trailingWord.ts`) evaluated a computed last argument more than once.
The argument was evaluated once to decide whether it was the word or the flag, again to read it, and, where a
detail flag wraps a word, a third time. A nested call there multiplied the work, and a volatile one could be
classified on one value and read as another.

## Fix

- `readLast` reads the last argument once. It is either left out, one value (evaluated), or a range that the
  handler reads as it reads every range.
- `namesWord` and the word's validation work on that one read. `wordFrom`, split out of `wordArg`, checks a value
  that has already been read against the words.
- `withDetailFlag` hands what it read to the handler it wraps (`TrailingHandler`'s optional third argument), so
  that `overGroupsWithWord` inside it does not read the argument again. A handler that ignores the third argument
  (the tests without a word) reads its ranges as before.

## Scope

- Only the reads in `trailingWord.ts` change. A last argument that is one computed value and is read as a group
  (not a word or a flag) is still read by the range reader after the classification read; that path is the
  shared range reading, not the trailing word.
- Other functions that evaluate a computed last argument twice (found by the same recording context: VLOOKUP,
  HLOOKUP, AGGREGATE, IMSUM, IMPRODUCT, OLS, ANOVA.RM, FIRWIN) have their own argument readers: #187, a
  separate issue.

## Tests

- `tests/engine/test_trailingWordReadOnce.ts`: every entry point (DUNN, CONOVER, DUNNETT, LEVENE, FLIGNER,
  ANOVA.TEST, ANOVA.TABLE, KRUSKAL, BARTLETT, FRIEDMAN) with a computed word, a computed unknown word and a
  computed TRUE or FALSE evaluates it once, under a recording `FunctionContext`. It fails on `main`.
- Behaviour: the old and new `trailingWord.ts` / `wordArg.ts` were run side by side on generated formulas (every
  entry point, two to four groups, and last arguments that are words in any case, unknown words, empty, booleans,
  numbers, errors, cell and range references, arrays and computed values, with and without a detail flag after
  them). Every answer was identical. A volatile last argument (`RAND()` inside it) is the intended exception: it is now classified and read as one value, where `main` could classify one draw and read another.
