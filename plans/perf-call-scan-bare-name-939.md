# Call scan: pass a name with no "(" after it whole (#939)

## Problem

The evaluator's call scan (`callsEvaluated` in `evaluator.ts`) stepped one character at a time and, at each step,
matched an anchored call pattern against a copy of the rest of the formula. Inside a long bare name such as the sheet
name of `=MMM…M!A1`, every step copied the rest and read the rest of the letter run before failing on the missing
`(`, so the formula took time in step with the square of the name's length. A quoted name is passed whole as a
literal and was not affected.

## Change

The decision made at each index moves into `callFoundAt` (`callScan.ts`, pure): a call of a callable name, a called
name written inside a longer one (reported as an unknown name, as before), or the index to read on from. It reads the
name with a sticky regex at the index, so nothing is copied. Where the name read there has no `(` after it, the scan
reads on from the end of that name instead of the next character.

Why no answer can change: a function name is `[A-Z][A-Z0-9_]*` then `.`-joined parts, and `(` is not one of its
characters. Any name starting inside the name read at `at` and followed by `(` would end at a `(`, and the text from
`at` to there would itself be a name followed by `(`, which the pattern at `at` would have found. So no index the
scan now passes over held a call or an unknown called name, and none holds a quote.

## Not in scope

A long bare name that is not a sheet name (`=MMM…M+1`) is still slow, in the reference and sheet-qualifier scans,
not in the call scan.

## Verification

- Throwaway harness: main's per-index loop copied verbatim beside `callFoundAt`, comparing the whole trace of calls
  and unknown names over generated text (names, dotted names, `..`, scripts other than Latin, surrogate pairs, long
  runs, quotes) under four callable predicates; and both engines over generated workbooks with bare, quoted, dotted
  and missing sheet names, calls and ranges. No differences. Each edited line mutated: every mutation shows
  differences except passing by one character instead of by the name, which changes only the cost.
- `tests/engine/test_callScan.ts`: `nameAt` and `callFoundAt` cases; the generated property that `callFoundAt` finds
  what reading at every index finds; a bare sheet name answering what the quoted one does; and a long bare sheet
  name read within a generous time bound that the per-index scan exceeds many times over.
