# feat: DATE.RANGE, a column of dates by pandas frequency

Issue: receptron/GUIChatPluginSpreadsheet#1737

## Goal

Spill the dates of a pandas.date_range call as Excel serials. A sheet can list every month's last business day, every other Friday, or the next working dates around a country's public holidays.

## Design

- `functions/date-range.ts` reads exactly two of start, end and periods. A blank reference is missing, a formula returning empty text is an invalid argument. WORKDAY, NETWORKDAYS, their .INTL forms and DATE.RANGE share `holidaysArg` with `rawRangeReader`. DATE.RANGE ignores holidays outside the calendar, including blank range cells read as zero.
- `dateRangeFrequency.ts` reads the case-sensitive aliases and a positive multiple. `dateRangeMath.ts` aligns the origin to a single offset before applying the multiple. An end with periods walks backwards and reverses the column.
- Read both bounds to the nearest millisecond. Count ticks and weeks in integer milliseconds so an exact final step stays in the spill. Month, quarter and year boundaries use absolute month numbers. Business days use NETWORKDAYS' count over the inclusive span and a set of excluded whole days.

## Decisions

- Use the engine's 1900 calendar, including serial 60. Preserve the supplied clock, including for custom business days (pandas.date_range with `CustomBusinessDay(n=k, holidays=holidays)`). A bound before that clock excludes its day.
- Check the 1,000,000-row limit before allocating the column. An empty sequence answers `#CALC!`. A requested date outside the calendar answers `#NUM!`.
- Use the sheet's date order for whole days and ISO.TODATE's date-time format for fractional serials. This also works when a cell supplies the frequency.

## Tests

- `tests/tools/generate_date_range_reference.py` writes the pandas 3.1.2 cases with seed 1737. `tests/engine/test_dateRange.ts` evaluates them through sheet formulas.
- Examples cover arguments, errors, holidays, precision and display. Random whole-second starts and exact multiples of hours, minutes and seconds check for k + 1 dates and a final serial within 1e-9 of the end. Generated spans compare each spill with every nth matching day enumerated independently. Replay with `DATE_RANGE_SEED`.
- Check the registry against `docs/functions.md` and run formatting, lint and typechecking.
