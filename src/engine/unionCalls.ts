/**
 * A call that answers one of its arguments as written, so may answer a union of references: LET's
 * calculation, the argument IF, IFS, CHOOSE or SWITCH chooses (`SUM(IF(A9>0,(A1,B1),C1))`). Which is
 * read by evaluating the conditions, index or case values through `evaluate`, as the call would. Pure.
 */

import { stripOuterParens } from "./condition";
import { parseFunctionArgs } from "./expressionText";
import { logicalOf } from "./logicalValues";
import { isValidName, parseLambda, substituteNames, type Binding } from "./nameBinding";
import { isSwitchMatch, switchCases, type SwitchCases } from "./functions/choose-math";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isUnion } from "./referenceAreas";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** What a condition or an index evaluates to, a failure as an error value. */
export type Evaluate = (text: string) => CellValue;

const CHOOSING_CALL = /^(LET|IF|IFS|CHOOSE|SWITCH)\s*\(/i;

/** The call `text` is, whole: its name and its arguments; or null. */
function callParts(text: string): { name: string; args: string[] } | null {
  const call = stripOuterParens(text);
  const match = CHOOSING_CALL.exec(call);
  const open = match ? match[0].length - 1 : -1;
  if (!match || closingBracket(blankedLiterals(call), open) !== call.length - 1) return null;
  return { name: (match[1] ?? "").toUpperCase(), args: parseFunctionArgs(call.slice(open + 1, -1)) };
}

/** What a LET name stands for while its calculation is read: a LAMBDA, so a call of it is inlined, or the text written. */
const bindingOf = (name: string, written: string): Binding => {
  const lambda = parseLambda(written);
  return lambda ? { name, lambda } : { name, text: `(${written})` };
};

/** LET's calculation with each name written in as the text it is bound to, or null for a malformed LET. */
function letCalculation(args: string[]): string | null {
  if (args.length < 3 || args.length % 2 === 0) return null;
  const pairs = Array.from({ length: (args.length - 1) / 2 }, (_, index) => ({ name: args[2 * index] ?? "", written: args[2 * index + 1] ?? "" }));
  if (!pairs.every(({ name }) => isValidName(name))) return null;
  const bindings = pairs.reduce<Binding[]>((bound, { name, written }) => [...bound, bindingOf(name, substituteNames(written, bound))], []);
  return substituteNames(args.at(-1) ?? "", bindings);
}

/** IF's branch its condition chooses (null when that branch is left out, or the condition fails). */
function ifBranch(args: string[], evaluate: Evaluate): string | null {
  const condition = logicalOf(evaluate(args[0] ?? ""));
  if (isSpreadsheetErrorValue(condition)) return null;
  return (condition ? args[1] : args[2]) ?? null;
}

/** CHOOSE's value its index picks, or null. */
function chooseValue(args: string[], evaluate: Evaluate): string | null {
  const index = evaluate(args[0] ?? "");
  return typeof index === "number" ? (args[Math.trunc(index)] ?? null) : null;
}

/** IFS's value for its first condition that holds, from the pair at `at`; null when none holds or a
 *  condition fails first. Conditions after the one that holds are not evaluated. */
function ifsValue(args: string[], evaluate: Evaluate, at = 0): string | null {
  if (at + 1 >= args.length) return null;
  const holds = logicalOf(evaluate(args[at] ?? ""));
  if (isSpreadsheetErrorValue(holds)) return null;
  return holds ? (args[at + 1] ?? null) : ifsValue(args, evaluate, at + 2);
}

/** SWITCH's result for the first case from `pairs` equal to `value`, or its default; null on an error.
 *  Case values after the matching one are not evaluated. */
function switchCase(args: string[], evaluate: Evaluate, value: CellValue, pairs: SwitchCases["pairs"], defaultAt: number | undefined): string | null {
  const [first, ...rest] = pairs;
  if (!first) return defaultAt === undefined ? null : (args[defaultAt] ?? null);
  const candidate = evaluate(args[first.valueAt] ?? "");
  if (isSpreadsheetErrorValue(candidate)) return null;
  return isSwitchMatch(value, candidate) ? (args[first.resultAt] ?? null) : switchCase(args, evaluate, value, rest, defaultAt);
}

/** SWITCH's chosen result: its expression evaluated, then its cases in order. */
function switchResult(args: string[], evaluate: Evaluate): string | null {
  const value = evaluate(args[0] ?? "");
  if (isSpreadsheetErrorValue(value)) return null;
  const { pairs, defaultAt } = switchCases(args.length);
  return switchCase(args, evaluate, value, pairs, defaultAt);
}

const CHOOSERS: Record<string, (args: string[], evaluate: Evaluate) => string | null> = {
  LET: (args) => letCalculation(args),
  IF: ifBranch,
  IFS: ifsValue,
  CHOOSE: (args, evaluate) => (args.length > 1 ? chooseValue(args, evaluate) : null),
  SWITCH: switchResult,
};

/** The argument a choosing call answers with, as written; null when there is none to read. */
const chosenArgument = (name: string, args: string[], evaluate: Evaluate): string | null => CHOOSERS[name]?.(args, evaluate) ?? null;

/** The union `text` answers, written out: itself when it is one, or the union a LET, IF, IFS, CHOOSE or
 *  SWITCH call answers with; null for anything else. */
export function unionAnsweredBy(text: string, evaluate: Evaluate): string | null {
  if (isUnion(text)) return text;
  const call = callParts(text);
  const chosen = call ? chosenArgument(call.name, call.args, evaluate) : null;
  return chosen === null ? null : unionAnsweredBy(chosen, evaluate);
}
