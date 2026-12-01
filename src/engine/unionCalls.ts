/**
 * A call that answers one of its arguments as written, so may answer a union of references: LET's
 * calculation, IF's chosen branch, CHOOSE's chosen value (`SUM(IF(A9>0,(A1,B1),C1))`). Which argument
 * is read by evaluating the condition or index through `evaluate`; nothing else is evaluated. Pure.
 */

import { stripOuterParens } from "./condition";
import { parseFunctionArgs } from "./expressionText";
import { logicalOf } from "./logicalValues";
import { isValidName, substituteNames, type Binding } from "./nameBinding";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isUnion } from "./referenceAreas";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellValue } from "./types";

/** What a condition or an index evaluates to, a failure as an error value. */
export type Evaluate = (text: string) => CellValue;

const CHOOSING_CALL = /^(LET|IF|CHOOSE)\s*\(/i;

/** The call `text` is, whole: its name and its arguments; or null. */
function callParts(text: string): { name: string; args: string[] } | null {
  const call = stripOuterParens(text);
  const match = CHOOSING_CALL.exec(call);
  const open = match ? match[0].length - 1 : -1;
  if (!match || closingBracket(blankedLiterals(call), open) !== call.length - 1) return null;
  return { name: (match[1] ?? "").toUpperCase(), args: parseFunctionArgs(call.slice(open + 1, -1)) };
}

/** LET's calculation with each name written in as the text it is bound to, or null for a malformed LET. */
function letCalculation(args: string[]): string | null {
  if (args.length < 3 || args.length % 2 === 0) return null;
  const pairs = Array.from({ length: (args.length - 1) / 2 }, (_, index) => ({ name: args[2 * index] ?? "", written: args[2 * index + 1] ?? "" }));
  if (!pairs.every(({ name }) => isValidName(name))) return null;
  const bindings = pairs.reduce<Binding[]>((bound, { name, written }) => [...bound, { name, text: `(${substituteNames(written, bound)})` }], []);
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

/** The argument a choosing call answers with, as written; null when there is none to read. */
function chosenArgument(name: string, args: string[], evaluate: Evaluate): string | null {
  if (name === "LET") return letCalculation(args);
  if (name === "IF") return ifBranch(args, evaluate);
  return args.length > 1 ? chooseValue(args, evaluate) : null;
}

/** The union `text` answers, written out: itself when it is one, or the union a LET, IF or CHOOSE call
 *  answers with; null for anything else. */
export function unionAnsweredBy(text: string, evaluate: Evaluate): string | null {
  if (isUnion(text)) return text;
  const call = callParts(text);
  const chosen = call ? chosenArgument(call.name, call.args, evaluate) : null;
  return chosen === null ? null : unionAnsweredBy(chosen, evaluate);
}
