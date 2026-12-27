/**
 * The calls a cell's formula writes at its top, inside no other call or bracket, each written once in the formula: so
 * nothing around one reads it again in one evaluation of the cell, as a call or a probe around it might (a spill
 * retried evaluates the cell anew). Pure.
 */
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { closingBrackets } from "./referenceCalls";

/** A call as written: its text, its name in capitals and its arguments. */
export interface WrittenCall {
  readonly text: string;
  readonly name: string;
  readonly args: readonly string[];
}

// A function name opening its bracket, not run on from a name, a cell or a sheet.
const CALL_OPEN = /(?<![\w.$!:'])([A-Z_][\w.]*)\(/gi;

/** The brackets open before each code unit of `blanked`. */
function depths(blanked: string): number[] {
  const depth = { value: 0 };
  return blanked.split("").map((char) => {
    const before = depth.value;
    depth.value += char === "(" ? 1 : char === ")" ? -1 : 0;
    return before;
  });
}

/** The calls written at the top of `formula` (its `=` optional), each written once in it. */
export function topLevelCalls(formula: string): WrittenCall[] {
  const text = formula.trim().replace(/^=/, "");
  const blanked = blankedLiterals(text);
  const closes = closingBrackets(blanked);
  const open = depths(blanked);
  return [...blanked.matchAll(CALL_OPEN)].flatMap((match) => {
    const bracket = match.index + match[0].length - 1;
    const close = closes[bracket] ?? -1;
    const written = text.slice(match.index, close + 1);
    if (close < 0 || open[match.index] !== 0 || text.split(written).length !== 2) return [];
    return [{ text: written, name: (match[1] ?? "").toUpperCase(), args: parseFunctionArgs(text.slice(bracket + 1, close)) }];
  });
}

/** The cell's formula as the evaluator holds it: as written (`rootFormula`), and a text rewritten whole from it. */
export interface CellForms {
  readonly rootFormula?: string;
  readonly cellRewrite?: string;
}

/** Whether `writtenFormula` is the cell's whole formula, or a call it writes at its top read on its own: so a call it
 *  writes at its own top is one the cell's formula writes there. */
export function isCellPart(writtenFormula: string, { rootFormula, cellRewrite }: CellForms): boolean {
  const written = writtenFormula.replace(/^=/, "").trim();
  if (cellRewrite?.trim() === written) return true;
  if (rootFormula === undefined) return false;
  return rootFormula.replace(/^=/, "").trim() === written || topLevelCalls(rootFormula).some((call) => call.text.trim() === written);
}
