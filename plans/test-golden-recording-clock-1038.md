# test: golden text-value cases compare against the year they run in (#1038)

## Symptom

From 2027-01-01, `tests/engine/test_textValueReadingExcel.ts` fails `kanji_ymd`, `mmm_2026` and `era_letter` of
`value_date_text_locale.golden.json`. Each formula writes `"cy"` when `YEAR(v)=YEAR(TODAY())`, and these three read a
date whose year is written (2026, R8). Excel recorded `cy` in 2026, so the answers hold only while the run is in 2026.

## Cause

The engine reads the clock through `new Date()` (TODAY, NOW, a date written without a year). The suite ran under the
real clock, so its answers moved with the run date. The engine has no clock option, and the recorded answers are
Excel's and are not edited.

## Fix

`tests/engine/recordingClock.ts` pins `new Date()` and `Date.now()` to a moment inside the recording year, with
`node:test`'s `mock.timers` (`apis: ["Date"]`), for the enclosing suite, and resets it after. The text-value golden
suite calls it. The engine is unchanged.

## Sweep

Every node:test suite (`tsx --test "tests/**/test_*.ts"`) was run with the clock moved into 2026, 2027 and a later year
by a preload replacing `Date` (outside the repo). Only this suite failed, and only outside 2026; with the fix all pass
in each year. The vitest suites and `mcp/` read no clock.
