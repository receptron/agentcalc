/**
 * Which argument IF, IFS, CHOOSE, SWITCH, IFERROR or IFNA answers with, or the one value it answers
 * instead, from its deciding arguments, each evaluated once through `evaluate`. The functions answer
 * from it, and an aggregate reads the chosen argument as if written in the call's place, so the two
 * cannot disagree. Pure: the evaluation is injected.
 */

import { chosenPosition, isSwitchMatch, switchCases, type SwitchCases } from "./functions/choose-math";
import { logicalOf } from "./logicalValues";
import { toScalarNumber } from "./numericCoercion";
import { isErrorResult, isSpreadsheetErrorValue, NA_ERROR } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** One value of a deciding argument, as the function reads it. */
export type ScalarEvaluate = (text: string) => CellValue;

/** The argument at `at` is the answer, or `value` is. */
export type Outcome = { at: number } | { value: CellValue };

/** How a choosing function decides, from its arguments. */
export type OutcomeOf = (args: string[], evaluate: ScalarEvaluate) => Outcome;

const argumentAt = (args: string[], at: number): string => args[at] ?? "";

/** IF: the branch its condition chooses; a left-out value_if_false is FALSE. */
export function ifOutcome(args: string[], evaluate: ScalarEvaluate): Outcome {
  const holds = logicalOf(evaluate(argumentAt(args, 0)));
  if (isSpreadsheetErrorValue(holds)) return { value: holds };
  const at = holds ? 1 : 2;
  return args[at] === undefined ? { value: false } : { at };
}

/** IFS: the value of its first condition that holds, from the pair at `at`; #N/A when none holds. */
export function ifsOutcome(args: string[], evaluate: ScalarEvaluate, at = 0): Outcome {
  if (at >= args.length) return { value: NA_ERROR };
  const holds = logicalOf(evaluate(argumentAt(args, at)));
  if (isSpreadsheetErrorValue(holds)) return { value: holds };
  return holds ? { at: at + 1 } : ifsOutcome(args, evaluate, at + 2);
}

/** CHOOSE: the value its index picks; outside the list #VALUE!. */
export function chooseOutcome(args: string[], evaluate: ScalarEvaluate): Outcome {
  const index = toScalarNumber(evaluate(argumentAt(args, 0)));
  if (isSpreadsheetErrorValue(index)) return { value: index };
  const position = chosenPosition(index, args.length - 1);
  return isSpreadsheetErrorValue(position) ? { value: position } : { at: position + 1 };
}

/** SWITCH's result for the first case from `pairs` equal to `value`, an error met among the case
 *  values, or undefined when none matches. Case values after the matching one are not evaluated. */
function matchedCase(args: string[], evaluate: ScalarEvaluate, value: CellValue, pairs: SwitchCases["pairs"]): Outcome | undefined {
  const [first, ...rest] = pairs;
  if (!first) return undefined;
  const candidate = evaluate(argumentAt(args, first.valueAt));
  if (isSpreadsheetErrorValue(candidate)) return { value: candidate };
  return isSwitchMatch(value, candidate) ? { at: first.resultAt } : matchedCase(args, evaluate, value, rest);
}

/** SWITCH: the result of the first case equal to its expression, else its default, else #N/A. */
export function switchOutcome(args: string[], evaluate: ScalarEvaluate): Outcome {
  const value = evaluate(argumentAt(args, 0));
  if (isSpreadsheetErrorValue(value)) return { value };
  const { pairs, defaultAt } = switchCases(args.length);
  return matchedCase(args, evaluate, value, pairs) ?? (defaultAt === undefined ? { value: NA_ERROR } : { at: defaultAt });
}

const FALLBACK: Outcome = { at: 1 };

/** IFERROR: its value when that is no error, else its fallback; a failure thrown while the value is
 *  evaluated is an error too. Text that merely spells an error is ordinary text. */
export function iferrorOutcome(args: string[], evaluate: ScalarEvaluate): Outcome {
  try {
    const value = evaluate(argumentAt(args, 0));
    return isErrorResult(value) ? FALLBACK : { value };
  } catch {
    return FALLBACK;
  }
}

/** IFNA: its value unless that is #N/A or nothing; a failure thrown while it is evaluated passes on. */
export function ifnaOutcome(args: string[], evaluate: ScalarEvaluate): Outcome {
  const value = evaluate(argumentAt(args, 0));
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
