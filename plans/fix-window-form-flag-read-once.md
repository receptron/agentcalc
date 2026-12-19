# Fix: ROLLING's window, ROMAN's form and FIRWIN's pass_zero are calculated twice (#226, in part)

## Problem

Each of these readers calculates an argument to tell its kind, then hands the argument to a second reader that
calculates it again:

- ROLLING: `isDurationWindow` calculates the window to tell a duration (`"7D"`) from a count; the count path then reads
  it with `numberArg`, and the duration path with `durationWindowArg`.
- ROMAN: `romanForm` calculates the form to tell TRUE or FALSE from a number, then reads a number with
  `numberArgument`.
- FIRWIN: `passZeroArg` calculates pass_zero to tell a word from a flag, then reads a flag with `flagArgument`.

A pure argument gives the same value both times; a volatile one (`RAND()`) can be told from one draw and read from
another, and the call does the work twice.

## Change

- `src/engine/calculatedOnce.ts`: `calculatingOnce(context, arg)`, the context with `arg` calculated at its first read;
  later reads answer that value, or throw that failure, again. Any other argument is calculated as before. Because a
  failure is replayed rather than turned into a value, a reader that threw before still throws, and one that read the
  failure as a value still does.
- ROLLING: `rollingHandler` makes one such context for the window and hands it to `isDurationWindow`, the count path's
  `numberArg`, and `durationRollingHandler`, which reads the window through it.
- ROMAN: `romanForm` reads the form through one such context for both reads.
- FIRWIN: `passZeroArg` reads pass_zero through one such context for both reads.

## Scope

- Inside each handler only. Where the evaluator lifts an argument element by element before the call (ROMAN's form
  written as `RANDARRAY(1,1,0,4,TRUE)`), it calculates the argument itself and then the handler does; that is the
  evaluator's read, recorded on #228.
- Left on #226: LFILTER and FILTFILT, whose double read (`filterAndSeries` reading its only argument as the series and
  as `b`) needs a call with one argument, which their `minArgs` of 2 refuses before the handler runs; and TRIMRANGE of
  an array, whose range is calculated ahead by the reference-call resolution (`rangeArgumentError`, shared with OFFSET) and again by `arrayAnswered`, a change to that shared layer.

## Tests

- `tests/engine/test_calculatedOnce.ts`: the held argument is calculated once, its failure replayed, other arguments
  calculated each time, and the context it was made from untouched.
- `tests/engine/test_windowFormFlagReadOnce.ts`: with a context that records each calculation, ROLLING's window (a
  count, and a duration with and without closed), ROMAN's form (TRUE, FALSE, a number) and FIRWIN's pass_zero (TRUE,
  FALSE, a word), written as a calculation, are calculated once, and each call answers what it answers with the
  argument written plainly; a companion check that each call answers rules out an early failure. Sending either read of
  any of the three readers back to the plain context turns it red.
- Differential against main: generated ROMAN, FIRWIN and ROLLING formulas (counts and durations, errors, blanks, text,
  arrays, `LET`, lambdas as the function) through the whole engine on both trees answer identically. The generator is
  not committed; the two suites above are what stays.
