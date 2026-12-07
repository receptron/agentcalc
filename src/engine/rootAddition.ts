/**
 * The left operand of a formula's outermost `+` or `-`: the operator Excel applies last, where it snaps a
 * cancellation to 0 (`=1E16+1.3-1E16` is 0, `=(1E16+1.3-1E16)` keeps 2). Pure.
 */

import { formulaTokens, isWhitespace, type FormulaToken } from "./formulaTokens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const OPENERS = new Set(["(", "{", "["]);
const CLOSERS = new Set([")", "}", "]"]);
// Below `+`/`-` in precedence (`&`, comparisons) or not an operator in a value (`,` `;`): the root is not an addition.
const OTHER_ROOTS = new Set(["&", "=", "<", ">", ",", ";"]);
// A postfix operator or a closing bracket ends an operand, so a sign after it is binary.
const OPERAND_ENDS = new Set([...CLOSERS, "%", "#"]);

interface Walk {
  depth: number;
  at: number;
  previous: FormulaToken | undefined;
  rootAt: number | null;
}

const endsOperand = (token: FormulaToken | undefined): boolean => token !== undefined && (token.kind !== "other" || OPERAND_ENDS.has(token.text));

/** The walk after `token` at depth 0: a binary sign there is the latest root candidate; null when the root is another operator. */
function atTopLevel(walk: Walk, token: FormulaToken): Walk | null {
  if (token.kind !== "other") return walk;
  if (OTHER_ROOTS.has(token.text)) return null;
  const isBinarySign = (token.text === "+" || token.text === "-") && endsOperand(walk.previous);
  return isBinarySign ? { ...walk, rootAt: walk.at } : walk;
}

/** The walk after `token`; null once the root is known not to be an addition. */
function step(walk: Walk | null, token: FormulaToken): Walk | null {
  if (walk === null) return null;
  const opens = token.kind === "other" && OPENERS.has(token.text);
  const closes = token.kind === "other" && CLOSERS.has(token.text);
  const read = walk.depth === 0 && !opens ? atTopLevel(walk, token) : walk;
  if (read === null) return null;
  const depth = read.depth + (opens ? 1 : 0) - (closes ? 1 : 0);
  return { depth, at: read.at + token.text.length, previous: isWhitespace(token) ? read.previous : token, rootAt: read.rootAt };
}

/** The text left of `formulaBody`'s outermost binary `+`/`-` (the body without its `=`), or null when its root is anything else. */
export function rootAdditionLeft(formulaBody: string): string | null {
  const start: Walk = { depth: 0, at: 0, previous: undefined, rootAt: null };
  const walk = formulaTokens(formulaBody, SPREADSHEET_ERRORS).reduce(step, start);
  if (walk === null || walk.rootAt === null || walk.depth !== 0) return null;
  return formulaBody.slice(0, walk.rootAt);
}
