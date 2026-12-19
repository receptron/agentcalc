# fix: the wavelet docs say what a left-out wavelet answers (#191)

## Problem

docs/functions.md says of DWT, IDWT, WAVEDEC and WAVEREC: "Any other name, or a left-out wavelet, is `#VALUE!`."

Each of these functions requires the wavelet, as `minArgs` in time-frequency.ts. Leaving it out is too few arguments,
which the engine answers `#ERROR!` for every function. Only an empty argument (`=DWT(x,)`) reaches the wavelet reader
and answers `#VALUE!`.

## Fix

- Docs only. The sentence now says that an empty wavelet argument is `#VALUE!` and that leaving it out is too few
  arguments (`#ERROR!`). CWT's bullet already says the same.

## Tests

- tests/engine/test_timeFrequency.ts, "wavelet refusals":
  - a new test checks that a left-out wavelet is `#ERROR!` for each of DWT, IDWT, WAVEDEC and WAVEREC;
  - the existing test keeps the empty-argument case as `#VALUE!`.
- The new test fails when DWT's `minArgs` is lowered to 1: the answer becomes `#VALUE!`.
