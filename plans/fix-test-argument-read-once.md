# Fix: the t-tests, WILCOXON.TEST and MAD calculate an option argument twice (#226, in part)

## Problem

Each of these tells a word from a number, or options from a second sample, by calculating an argument, then reads it
again: T.TEST, TTEST and TTEST.1SAMP's tails (`tailsArg` calculated it to look for one of scipy's words, then
`numberArg` calculated it again), MAD's scale (`scaleArg` looked for "normal", then `numberArg`), and WILCOXON.TEST's
second argument (`startsOptions` calculated it to tell options from a sample, then `testOptions` read the alternative
again). A pure argument gives the same value both times; a volatile one (`RAND()`) could be checked from one draw and
read from another.

## Change

- `registry.ts`: `numberFromCalculated` reads a value already calculated as `numberArgumentAt` reads an argument (one
  written empty is 0).
- `testArgs.ts`: `tailsArg` reads its number from the value it calculated. `singleValueAt` answers the value of a single
  value argument (replacing `isSingleValueMatching`), and `testOptions` takes an alternative already calculated; a
  left-out alternative keeps its default.
- `hypothesis-tests.ts`: when WILCOXON.TEST's second argument starts the options, it reuses the value it calculated to tell them from a sample. A second sample is still calculated to decide and then read as a range.
- `robust-statistics.ts`: MAD's scale is read from the value it calculated.

## Scope

- The t-test, WILCOXON.TEST and MAD rows of #226's table. A second sample written as a calculation that answers a table
  is not a single value, so it is read once as before.
- The regression rows are #254; ROLLING, ROMAN, TRIMRANGE, FIRWIN, LFILTER and FILTFILT stay open on #226.

## Tests

- `tests/engine/test_testArgumentReadOnce.ts`: with a context that records each calculation and table read, every
  argument read as one value (tails, mu, type, the alternative, detail, scale), with detail supplied for every form, of T.TEST, TTEST, TTEST.1SAMP,
  WILCOXON.TEST and MAD, written as a calculation, is read once, and the call answers what it answers with the argument
  written plainly; a companion check pins that each call answers a test. The tails, WILCOXON's alternative and MAD's
  scale cases are red before this change.
- Differential run: the old files beside the new ones over generated sheets and formulas (tails as numbers, words in
  any case, bad words, booleans, errors and empty; WILCOXON.TEST with a second sample, options or an empty second
  argument; MAD scales as words, numbers, text numbers, booleans, errors and empty): identical answers on every seed run.
