/**
 * How a function name is spelled before "(": a letter, then letters, digits and `_`, with
 * `.`-joined parts for the names current Excel uses (`PERCENTILE.INC`, `STDEV.S`). A part may start
 * with a digit (`T.DIST.2T`) or hold `_` (Google Sheets' `ARRAY_CONSTRAIN`). Used as a regex SOURCE
 * by every place that looks for a call.
 */
const nameSource = (partCharacters: string): string => `[A-Z][${partCharacters}]*(?:\\.[${partCharacters}]+)*`;

export const FUNCTION_NAME_SOURCE = nameSource("A-Z0-9_");

/** The names a custom function may be defined with: letters and digits only, no `_`. */
export const DEFINABLE_FUNCTION_NAME_SOURCE = nameSource("A-Z0-9");
