/**
 * Whether a bound value is a drawn choice in the small shape a LET binding may hold beside a literal INDIRECT: one
 * catcher or choice whose only draw is its first argument, every other argument a cell or a value drawing nothing.
 * A draw anywhere else runs later, under the veto the formula keeps, and so in another order than the written form.
 * Pure: whether a function is built in is injected.
 */

import { isGridCellWord } from "./excelGrid";
import { isOther, type FormulaToken } from "./formulaTokens";
import { wholeCall } from "./heldDecisions";
import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { evaluatesAlike } from "./answersAlike";
import { handedDrawStarts } from "./drawnOperands";

const CHOICES = new Set(["IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA"]);
const CATCHERS = new Set(["IFERROR", "IFNA"]);
// Calls that read no reference and defer no argument.
const PLAIN_CALLS = new Set(["RAND", "RANDBETWEEN", "NA"]);
const PLAIN_OTHERS = new Set(["+", "-", "*", "/", "^", "<", ">", "=", "&", "%", "(", ")", ","]);
const LOGICAL = /^(?:TRUE|FALSE)$/i;

/** Whether the word at `at` is a call of `PLAIN_CALLS`, or else a cell on the grid or a logical. */
function isPlainWord(tokens: readonly FormulaToken[], at: number): boolean {
  const text = tokens[at]?.text ?? "";
  if (isOther(tokens[at + 1], "(")) return PLAIN_CALLS.has(text.toUpperCase());
  return isGridCellWord(text) || LOGICAL.test(text);
}

/** Whether the token at `at` may stand in a plain expression: a plain word, an operator or bracket of `PLAIN_OTHERS`,
 *  a number, text or an error. */
function isPlainToken(tokens: readonly FormulaToken[], at: number): boolean {
  const kind = tokens[at]?.kind;
  if (kind === "word") return isPlainWord(tokens, at);
  if (kind === "other") return PLAIN_OTHERS.has(tokens[at]?.text ?? "");
  return kind === "number" || kind === "text" || kind === "error";
}

/** Whether `text` (in the evaluator's form) answers alike each time it is read and hands no draw to a helper
 *  (`REDUCE(1,{1},RANDBETWEEN)`), which `evaluatesAlike` reads as a name. */
export const drawsNothing = (text: string, isBuiltIn: (name: string) => boolean): boolean =>
  evaluatesAlike(text, isBuiltIn) && handedDrawStarts(text).size === 0;

/** Whether `text` (in the evaluator's form) is a plain expression: every token `isPlainToken`. */
export function isPlainExpression(text: string): boolean {
  const tokens = evaluatorFormTokens(text);
  return tokens.length > 0 && tokens.every((_, at) => isPlainToken(tokens, at));
}

/** Whether `text` (in the evaluator's form) is one of `CHOICES` whose first argument is a plain expression, or for a
 *  catcher such a choice, and whose every other argument is a cell or a plain expression answering alike. */
export function isPlainDrawnChoice(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const call = wholeCall(text);
  if (call === null || !CHOICES.has(call.name)) return false;
  const [first = "", ...rest] = call.args;
  const firstFits = isPlainExpression(first) || (CATCHERS.has(call.name) && isPlainDrawnChoice(first, isBuiltIn));
  return firstFits && rest.length > 0 && rest.every((arg) => isPlainExpression(arg) && drawsNothing(arg, isBuiltIn));
}
