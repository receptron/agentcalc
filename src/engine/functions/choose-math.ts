/**
 * The choices CHOOSE and SWITCH make, before any value is evaluated: which argument is the answer.
 */

import { compareText } from "../textCollation";
import { VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";

/** CHOOSE: the 0-based position of value `index` (truncated) among `count`; outside 1–count #VALUE!. */
export function chosenPosition(index: number, count: number): number | SpreadsheetError {
  const position = Math.trunc(index);
  return position >= 1 && position <= count ? position - 1 : VALUE_ERROR;
}

/** Whether SWITCH takes `candidate` as equal to `value`: two texts without regard to case, two
 *  numbers or two logical values as themselves, and nothing across kinds ("10" is not 10). */
export function isSwitchMatch(value: CellValue | null, candidate: CellValue | null): boolean {
  if (typeof value === "string" && typeof candidate === "string") return compareText(value, candidate) === 0;
  // An error is the answer before any comparison, never a value to match.
  if (isSpreadsheetErrorValue(value) || isSpreadsheetErrorValue(candidate)) return false;
  return typeof value === typeof candidate && value === candidate;
}

/** SWITCH's arguments after the expression: the value / result pairs and the default, if any. */
export interface SwitchCases {
  pairs: { valueAt: number; resultAt: number }[];
  defaultAt: number | undefined;
}

/** How SWITCH's arguments after the first pair up: an odd one left at the end is the default. */
export function switchCases(argCount: number): SwitchCases {
  const caseCount = Math.floor((argCount - 1) / 2);
  const pairs = Array.from({ length: caseCount }, (_, i) => ({ valueAt: 1 + i * 2, resultAt: 2 + i * 2 }));
  return { pairs, defaultAt: (argCount - 1) % 2 === 1 ? argCount - 1 : undefined };
}
