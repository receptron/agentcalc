/**
 * Whether a formula's text answers a value, never a reference, by its grammar alone. Only these forms are permitted,
 * outer brackets aside:
 * - an operator outside every bracket that answers a value: arithmetic, comparison, joining, percent, a leading minus
 *   or a plus after an operand (a sign before one, `++A2` or `@+A2`, answers its operand as written);
 * - the whole text one call, its bracket touching its name, to a built-in function that answers no reference (Excel's
 *   reference-answering functions, a LET and a LAMBDA excepted).
 * Anything else is refused, whatever it answers: a reference, a name, a bracketed reference, a spill or an
 * intersection, a call to a function not built in. Pure: which names are public built-in functions is injected.
 */

import { formulaTokens } from "./formulaTokens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { MAY_ANSWER_REFERENCE } from "./valueCallRangeEnd";

const VALUE_OPERATORS: ReadonlySet<string> = new Set(["-", "*", "/", "^", "&", "=", "<", ">", "%"]);
const PLUS = "+";
const DEPTH_CHANGE: Readonly<Record<string, number>> = { "(": 1, "{": 1, ")": -1, "}": -1 };
// Those beside `:`, and SINGLE, which answers the cell `@` would.
const REFERENCE_CALLS: ReadonlySet<string> = new Set([...MAY_ANSWER_REFERENCE, "SINGLE"]);
// The tokens a binary operator follows: an operand, a closing bracket, a percent sign.
const ENDS_OPERAND: ReadonlySet<string> = new Set(["", ")", "}", "%"]);
const CALL_START = /^([A-Za-z_][\w.]*)\(/;

/** The texts of `text`'s tokens outside every bracket, spaces left out, a bracket's own ends included; any token that is
 *  no operator or bracket as "". */
function outermostTokens(text: string): string[] {
  const state = { depth: 0 };
  return formulaTokens(blankedLiterals(text), SPREADSHEET_ERRORS).flatMap(({ kind, text: piece }) => {
    const change = kind === "other" ? (DEPTH_CHANGE[piece] ?? 0) : 0;
    const outside = state.depth === 0 || (change < 0 && state.depth + change === 0);
    state.depth += change;
    return outside && piece.trim() !== "" ? [kind === "other" ? piece : ""] : [];
  });
}

/** Whether `text` holds a value-answering operator outside every bracket. */
function answersValueByOperator(text: string): boolean {
  const tokens = outermostTokens(text);
  return tokens.some((piece, at) => VALUE_OPERATORS.has(piece) || (piece === PLUS && ENDS_OPERAND.has(tokens[at - 1] ?? PLUS)));
}

/** Whether `text` is one whole call to a public built-in function answering no reference. */
function answersValueByCall(text: string, isPublicBuiltIn: (name: string) => boolean): boolean {
  const name = CALL_START.exec(text)?.[1] ?? "";
  if (name === "" || closingBracket(blankedLiterals(text), name.length) !== text.length - 1) return false;
  return isPublicBuiltIn(name) && !REFERENCE_CALLS.has(name.toUpperCase());
}

/** Whether `text` answers a value, never a reference, by the permitted forms above. */
export function answersValueByGrammar(text: string, isPublicBuiltIn: (name: string) => boolean): boolean {
  const inner = stripOuterParens(text.trim()).trim();
  return answersValueByOperator(inner) || answersValueByCall(inner, isPublicBuiltIn);
}
