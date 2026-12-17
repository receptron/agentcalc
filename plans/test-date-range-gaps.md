# test: tighten the DATE.RANGE tests (#94)

Test-only: the engine already answers each case; these pin it.

- Date text before 1900 is `#VALUE!` in a bound and in a holiday: `"1899-12-31",,1` and `46023,,1,"B","1899-12-31"`.
- A fractional monthly series shows its clock: `DATE.RANGE(DATE(2026,1,15)+0.5,,2,"MS")` shows `2026-02-01 12:00:00`
  and `2026-03-01 12:00:00`.
- A referenced empty-text periods is `#VALUE!` with both bounds given (`46023,46024,A1`), not read as left out.
- Holidays are refused with BMS and BME, as with D and ME.

## Verification

- Allowing holidays with BMS / BME, and reading an empty-text periods as left out, each pass the old tests and fail the
  new ones.
