/**
 * The closed shape of a LET whose bindings may hold a drawn choice beside a literal INDIRECT. Its one drawn choice is
 * a catcher or choice whose only draw is its first argument; its other values and its calculation are plain pieces of
 * cells, names bound before it that shadow no built-in, and a few functions that read no decision. Anything else may draw later, or read the veto the
 * formula keeps, and so answer otherwise than the written form. Pure: whether a function is built in is injected.
 */

import { isGridCellWord } from "./excelGrid";
import { isOther, type FormulaToken } from "./formulaTokens";
import { wholeCall } from "./heldDecisions";
import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { evaluatesAlike } from "./answersAlike";

const CHOICES = new Set(["IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA"]);
const CATCHERS = new Set(["IFERROR", "IFNA"]);
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const OPERATORS = ["+", "-", "*", "/", "^", "<", ">", "=", "&", "%", "(", ")", ","];
// A `!` outside text sends SUM and COUNT down a reader of the veto (statistical.ts): no error literal but `#N/A`.
const SHEET_MARK = "!";

/** The calls, operators and names a plain text may write; any other word must be a cell on the grid or a logical. */
interface Vocabulary {
  readonly calls: ReadonlySet<string>;
  readonly others: ReadonlySet<string>;
  readonly names: ReadonlySet<string>;
}

// A drawn choice's arguments: calls that read no reference and defer no argument.
const EXPRESSION: Vocabulary = { calls: new Set(["RAND", "RANDBETWEEN", "NA"]), others: new Set(OPERATORS), names: new Set() };
// A LET's other values and calculation: calls that draw nothing and read no decision, and ranges of the LET's names.
const PIECE_CALLS = new Set(["SUM", "ROWS", "COUNT", "COUNTBLANK", "ISBLANK", "ISREF", "TRANSPOSE", "INDIRECT"]);
const PIECE_OTHERS = new Set([...OPERATORS, ":"]);

// A word spelled in ASCII: `ı1`, `ſUM` and `falſe` fold to a cell, a call and a logical but are none of them.
const ASCII_WORD = /^[A-Za-z0-9_.$]+$/;

/** Whether the word at `at` is spelled in ASCII and is a call `vocabulary` lists, or else one of its names, a cell on
 *  the grid or a logical. */
function isPlainWord(tokens: readonly FormulaToken[], at: number, vocabulary: Vocabulary): boolean {
  const spelled = tokens[at]?.text ?? "";
  const text = spelled.toUpperCase();
  if (!ASCII_WORD.test(spelled)) return false;
  if (isOther(tokens[at + 1], "(")) return vocabulary.calls.has(text);
  return vocabulary.names.has(text) || isGridCellWord(text) || LOGICAL.test(text);
}

/** Whether the token at `at` may stand in a plain text: a plain word, an operator `vocabulary` lists, a number, text
 *  or an error literal writing no `!`. */
function isPlainToken(tokens: readonly FormulaToken[], at: number, vocabulary: Vocabulary): boolean {
  const kind = tokens[at]?.kind;
  if (kind === "word") return isPlainWord(tokens, at, vocabulary);
  if (kind === "other") return vocabulary.others.has(tokens[at]?.text ?? "");
  return kind === "number" || kind === "text" || (kind === "error" && !(tokens[at]?.text ?? "").includes(SHEET_MARK));
}

/** Whether `text` (in the evaluator's form) is non-empty and every token of it `isPlainToken` under `vocabulary`. */
function isPlainText(text: string, vocabulary: Vocabulary): boolean {
  const tokens = evaluatorFormTokens(text);
  return tokens.length > 0 && tokens.every((_, at) => isPlainToken(tokens, at, vocabulary));
}

/** Whether `text` (in the evaluator's form) is a plain expression: cells, logicals, numbers, text, errors, operators
 *  and calls of RAND, RANDBETWEEN and NA only. */
export const isPlainExpression = (text: string): boolean => isPlainText(text, EXPRESSION);

/** Whether `text` (in the evaluator's form) is a plain piece of a LET binding `names` (upper case): cells, those
 *  names, logicals, numbers, text, errors, operators, ranges and calls of `PIECE_CALLS` only. It draws nothing. */
export const isPlainPiece = (text: string, names: ReadonlySet<string>): boolean => isPlainText(text, { calls: PIECE_CALLS, others: PIECE_OTHERS, names });

/** Whether `text` (in the evaluator's form) is one of `CHOICES` whose first argument is a plain expression, or for a
 *  catcher such a choice, and whose every other argument is a plain expression answering alike. */
export function isPlainDrawnChoice(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const call = wholeCall(text);
  if (call === null || !CHOICES.has(call.name)) return false;
  const [first = "", ...rest] = call.args;
  const firstFits = isPlainExpression(first) || (CATCHERS.has(call.name) && isPlainDrawnChoice(first, isBuiltIn));
  return firstFits && rest.length > 0 && rest.every((arg) => isPlainExpression(arg) && evaluatesAlike(arg, isBuiltIn));
}
