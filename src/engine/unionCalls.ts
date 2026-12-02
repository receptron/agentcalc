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
import { isSoleReference } from "./spillCandidate";
import { writesUnion } from "./unionArguments";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";
import { isCellArray } from "./cellArray";

/** What a condition or an index evaluates to, a failure as an error value. */
export type Evaluate = (text: string) => FormulaValue;

/** A value that decides one argument: an array (`IF(A1:A3>0,…)`) decides one per element, so none here. */
const oneValue = (value: FormulaValue): CellValue | null => (isCellArray(value) ? null : value);

const CHOOSING_CALL = /^(LET|IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA)\s*\(/i;

/** The choosing call `text` is, whole: its name and its arguments; or null. */
export function callParts(text: string): { name: string; args: string[] } | null {
  const call = stripOuterParens(text);
  const match = CHOOSING_CALL.exec(call);
  const open = match ? match[0].length - 1 : -1;
  if (!match || closingBracket(blankedLiterals(call), open) !== call.length - 1) return null;
  return { name: (match[1] ?? "").toUpperCase(), args: parseFunctionArgs(call.slice(open + 1, -1)) };
}

/** A number or logical value written as a formula reads it; null for anything else (text, an error, a table). */
function writtenValue(value: FormulaValue): string | null {
  if (typeof value === "number") return Number.isFinite(value) ? `(${String(value)})` : null;
  return typeof value === "boolean" ? (value ? "TRUE" : "FALSE") : null;
}

/** What a LET name stands for while its calculation is read, or null when it cannot be written: a
 *  LAMBDA, inlined where called; a reference or union as written; any other value evaluated once and
 *  written as its number or logical value, so `LET(x,RAND(),x=x)` reads one draw, as LET does. */
function bindingOf(name: string, written: string, evaluate: Evaluate): Binding | null {
  const lambda = parseLambda(written);
  if (lambda) return { name, lambda };
  if (isSoleReference(written) || isUnion(written)) return { name, text: `(${written.trim()})` };
  const union = writesUnion(written) ? unionAnsweredBy(written, evaluate) : null;
  if (union !== null) return { name, text: `(${union})` };
  const value = writtenValue(evaluate(written));
  return value === null ? null : { name, text: value };
}

/** LET's calculation with each name written in, or null for a malformed LET or a value that cannot be written. */
function letCalculation(args: string[], evaluate: Evaluate): string | null {
  if (args.length < 3 || args.length % 2 === 0) return null;
  const pairs = Array.from({ length: (args.length - 1) / 2 }, (_, index) => ({ name: args[2 * index] ?? "", written: args[2 * index + 1] ?? "" }));
  if (!pairs.every(({ name }) => isValidName(name))) return null;
  const bindings = pairs.reduce<Binding[] | null>((bound, { name, written }) => {
    const binding = bound === null ? null : bindingOf(name, substituteNames(written, bound), evaluate);
    return bound === null || binding === null ? null : [...bound, binding];
  }, []);
  return bindings === null ? null : substituteNames(args.at(-1) ?? "", bindings);
}

/** IF's branch its condition chooses (null when that branch is left out, or the condition fails). */
function ifBranch(args: string[], evaluate: Evaluate): string | null {
  const value = oneValue(evaluate(args[0] ?? ""));
  const condition = value === null ? null : logicalOf(value);
  if (condition === null || isSpreadsheetErrorValue(condition)) return null;
  return (condition ? args[1] : args[2]) ?? null;
}

/** CHOOSE's value its index picks, or null. */
function chooseValue(args: string[], evaluate: Evaluate): string | null {
  const index = oneValue(evaluate(args[0] ?? ""));
  return typeof index === "number" && index >= 1 ? (args[Math.trunc(index)] ?? null) : null;
}

/** IFS's value for its first condition that holds, from the pair at `at`; null when none holds or a
 *  condition fails first. Conditions after the one that holds are not evaluated. */
function ifsValue(args: string[], evaluate: Evaluate, at = 0): string | null {
  if (at + 1 >= args.length) return null;
  const value = oneValue(evaluate(args[at] ?? ""));
  const holds = value === null ? null : logicalOf(value);
  if (holds === null || isSpreadsheetErrorValue(holds)) return null;
  return holds ? (args[at + 1] ?? null) : ifsValue(args, evaluate, at + 2);
}

/** SWITCH's result for the first case from `pairs` equal to `value`, or its default; null on an error.
 *  Case values after the matching one are not evaluated. */
function switchCase(args: string[], evaluate: Evaluate, value: CellValue, pairs: SwitchCases["pairs"], defaultAt: number | undefined): string | null {
  const [first, ...rest] = pairs;
  if (!first) return defaultAt === undefined ? null : (args[defaultAt] ?? null);
  const candidate = oneValue(evaluate(args[first.valueAt] ?? ""));
  if (candidate === null || isSpreadsheetErrorValue(candidate)) return null;
  return isSwitchMatch(value, candidate) ? (args[first.resultAt] ?? null) : switchCase(args, evaluate, value, rest, defaultAt);
}

/** SWITCH's chosen result: its expression evaluated, then its cases in order. */
function switchResult(args: string[], evaluate: Evaluate): string | null {
  const value = oneValue(evaluate(args[0] ?? ""));
  if (value === null || isSpreadsheetErrorValue(value)) return null;
  const { pairs, defaultAt } = switchCases(args.length);
  return switchCase(args, evaluate, value, pairs, defaultAt);
}

const CHOOSERS: Record<string, (args: string[], evaluate: Evaluate) => string | null> = {
  LET: letCalculation,
  IF: ifBranch,
  IFS: ifsValue,
  CHOOSE: (args, evaluate) => (args.length > 1 ? chooseValue(args, evaluate) : null),
  SWITCH: switchResult,
};

/** The argument a choosing call answers with, as written; null when there is none to read. */
export const chosenArgument = (name: string, args: string[], evaluate: Evaluate): string | null => CHOOSERS[name]?.(args, evaluate) ?? null;

/** The argument `text` answers with as written, through IF, IFS, CHOOSE and SWITCH calls, each
 *  choosing by its condition, index or case values; through LET only to a union, as LET's names stand
 *  for values. Null when `text` is no such call or nothing decides. Each condition is evaluated once,
 *  so the caller writes the answer in the call's place rather than evaluating the call again. */
export function chosenAnswer(text: string, evaluate: Evaluate): string | null {
  if (isUnion(text)) return text;
  const call = callParts(text);
  const chosen = call ? chosenArgument(call.name, call.args, evaluate) : null;
  if (call === null || chosen === null || chosen.trim() === "") return null;
  const deeper = chosenAnswer(chosen, evaluate);
  if (call.name === "LET") return deeper !== null && isUnion(deeper) ? deeper : null;
  return deeper ?? chosen;
}

/** The union `text` answers, written out, or null. */
export function unionAnsweredBy(text: string, evaluate: Evaluate): string | null {
  const answer = chosenAnswer(text, evaluate);
  return answer !== null && isUnion(answer) ? answer : null;
}
