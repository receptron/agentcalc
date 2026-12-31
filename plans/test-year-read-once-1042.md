# test: three tests read the year twice (#1042)

## Symptom

`test_numericDateText.ts`, `test_dateParse.ts` and `test_monthFirstDates.ts` compare an answer that depends on the
current year against a second reading of it: the expected year read by the test (at module load, or after the
formula), or a second workbook calculation. A run that crosses local midnight at New Year between the two reads
compares two years. Any run inside one year passes.

## Fix

Each block that compares year-dependent answers now runs under `pinRecordingClock()` from
`tests/engine/recordingClock.ts`, and takes its expected year from `RECORDING_YEAR`:

- `test_numericDateText.ts`: the formula-reader suite is pinned; the rule is asked at `RECORDING_YEAR`.
- `test_dateParse.ts`: the year-less `DATEPARSE` case sits in a pinned nested suite and expects `RECORDING_YEAR`. The
  round-trip suite's `Date.now()` seed stays on the real clock.
- `test_monthFirstDates.ts`: the generated suite is pinned, so both workbook modes and the `claimed` filter
  (`YEAR = RECORDING_YEAR`) read the same year.

The engine is unchanged.

## Verification

A preload (outside the repo) replaces `Date` so that the test file's first clock read answers just before local
midnight on Dec 31, then moves forward either in real time or by a fixed step per read. Placing midnight at each read
in turn, the `origin/main` version of each file fails where midnight falls between its two reads, and the changed
files pass at every position tried.
