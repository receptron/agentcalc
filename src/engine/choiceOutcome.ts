/**
 * Which argument IF, IFS, CHOOSE, SWITCH, IFERROR or IFNA answers with, or the one value it answers
 * instead, from its deciding arguments, each read once through `read`. The functions answer
 * from it, and an aggregate reads the chosen argument as if written in the call's place, so the two
 * cannot disagree. Pure: the reading of an argument is injected.
 */

import { chosenPosition, isSwitchMatch, switchCases, type SwitchCases } from "./functions/choose-math";
import { logicalOf } from "./logicalValues";
import { toScalarNumber } from "./numericCoercion";
import { isErrorResult, isSpreadsheetErrorValue, NA_ERROR } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** The value of the argument at a place, as the function reads a deciding argument: one value. */
export type ReadArgument = (at: number) => CellValue | null;

/** The argument at `at` is the answer, or `value` is. */
export type Outcome = { at: number } | { value: CellValue };

/** How a choosing function decides, from its arguments. */
export type OutcomeOf = (args: string[], read: ReadArgument) => Outcome;

/** IF: the branch its condition chooses; a left-out value_if_false is FALSE. */
export function ifOutcome(args: string[], read: ReadArgument): Outcome {
  const holds = logicalOf(read(0));
  if (isSpreadsheetErrorValue(holds)) return { value: holds };
  const at = holds ? 1 : 2;
  return args[at] === undefined ? { value: false } : { at };
}

/** IFS: the value of its first condition that holds, from the pair at `at`; #N/A when none holds. A
 *  last condition without its value is never read. */
export function ifsOutcome(args: string[], read: ReadArgument, at = 0): Outcome {
  if (at + 1 >= args.length) return { value: NA_ERROR };
  const holds = logicalOf(read(at));
  if (isSpreadsheetErrorValue(holds)) return { value: holds };
  return holds ? { at: at + 1 } : ifsOutcome(args, read, at + 2);
}

/** CHOOSE: the value its index picks; outside the list #VALUE!. */
export function chooseOutcome(args: string[], read: ReadArgument): Outcome {
  // The sheet's day/month order is not threaded here: a date text's serial is past any list whichever
  // way it is read, apart from dates in the first days of 1900.
  // A blank index reads as 0, which no list holds: #VALUE!.
  const index = toScalarNumber(read(0) ?? 0, false);
  if (isSpreadsheetErrorValue(index)) return { value: index };
  const position = chosenPosition(index, args.length - 1);
  return isSpreadsheetErrorValue(position) ? { value: position } : { at: position + 1 };
}

/** SWITCH's result for the first case from `pairs` equal to `value`, an error met among the case
 *  values, or undefined when none matches. Case values after the matching one are not evaluated. */
function matchedCase(read: ReadArgument, value: CellValue | null, pairs: SwitchCases["pairs"]): Outcome | undefined {
  const [first, ...rest] = pairs;
  if (!first) return undefined;
  const candidate = read(first.valueAt);
  if (isSpreadsheetErrorValue(candidate)) return { value: candidate };
  return isSwitchMatch(value, candidate) ? { at: first.resultAt } : matchedCase(read, value, rest);
}

/** SWITCH: the result of the first case equal to its expression, else its default, else #N/A. */
export function switchOutcome(args: string[], read: ReadArgument): Outcome {
  const value = read(0);
  if (isSpreadsheetErrorValue(value)) return { value };
  const { pairs, defaultAt } = switchCases(args.length);
  return matchedCase(read, value, pairs) ?? (defaultAt === undefined ? { value: NA_ERROR } : { at: defaultAt });
}

const FALLBACK: Outcome = { at: 1 };

/** IFERROR: its value when that is no error, else its fallback; a failure thrown while the value is
 *  evaluated is an error too. Text that merely spells an error is ordinary text. */
export function iferrorOutcome(_args: string[], read: ReadArgument): Outcome {
  try {
    const value = read(0);
    return value === null || isErrorResult(value) ? FALLBACK : { value };
  } catch {
    return FALLBACK;
  }
}

/** IFNA: its value unless that is #N/A or nothing; a failure thrown while it is evaluated passes on. */
export function ifnaOutcome(_args: string[], read: ReadArgument): Outcome {
  const value = read(0);
  const isNotAvailable = value === null || value === undefined || (isSpreadsheetErrorValue(value) && value.code === NA_ERROR.code);
  return isNotAvailable ? FALLBACK : { value };
}

/** Each choosing function's outcome, by name. */
export const CHOICE_OUTCOMES: Readonly<Record<string, OutcomeOf>> = {
  IF: ifOutcome,
  IFS: ifsOutcome,
  CHOOSE: chooseOutcome,
  SWITCH: switchOutcome,
  IFERROR: iferrorOutcome,
  IFNA: ifnaOutcome,
};
