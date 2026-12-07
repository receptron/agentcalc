/**
 * How a function name is spelled before "(": a letter, then letters, digits and `_`, with
 * `.`-joined parts for the names current Excel uses (`PERCENTILE.INC`, `STDEV.S`). A part may start
 * with a digit (`T.DIST.2T`) or hold `_` (Google Sheets' `ARRAY_CONSTRAIN`). Used as a regex SOURCE
 * by every place that looks for a call.
 */
import { characterBefore, followsNameCharacter } from "./nameCharacters";

const nameSource = (partCharacters: string): string => `[A-Z][${partCharacters}]*(?:\\.[${partCharacters}]+)*`;

export const FUNCTION_NAME_SOURCE = nameSource("A-Z0-9_");

/** The names a custom function may be defined with: letters and digits only, no `_`. */
export const DEFINABLE_FUNCTION_NAME_SOURCE = nameSource("A-Z0-9");

/** Where the name holding `index` of `text` starts: back past every character a name holds. A call
 *  found at `index` is a call only when it starts there; inside `__pow(` or `_SUM(` it is part of a
 *  longer name no function has. */
export function nameStartBefore(text: string, index: number): number {
  const start = { at: index };
  while (followsNameCharacter(text, start.at)) start.at -= characterBefore(text, start.at).length;
  return start.at;
}
