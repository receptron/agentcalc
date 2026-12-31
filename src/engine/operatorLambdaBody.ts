/**
 * Whether a call of a LAMBDA, written in, is a calculation of value operators alone over literals (`1+2`, `(5)*2`,
 * `"a"&"b"`), so that it answers a value and holds no reference, union, sheet, array, error literal, call, draw or name.
 * Permitted, and nothing else:
 * - each piece of the body is a number, a double-quoted text, TRUE or FALSE, one of the parameters, a value operator, a
 *   bracket or a space; a backslash only inside a text;
 * - the pieces read as one well-formed calculation, two operands never side by side (a space between them intersects);
 * - a body naming a parameter has a value operator outside its brackets other than a sign `+`, and every argument the
 *   call writes is a literal, signs before it allowed: an argument of any other kind would be read in its place.
 * Pure.
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { matchedForm } from "./boundNames";
import { stripOuterParens } from "./outerParens";
import { isPlainLiteral } from "./drawnChoiceDecider";
import { EVALUATOR_QUOTES, isLoneLiteral } from "./stringLiterals";

const SIGNS = new Set(["+", "-"]);
const BINARY_OPERATORS = new Set(["*", "/", "^", "&", "=", "<", ">", "<=", ">=", "<>"]);
const COMPARISON_PAIRS = new Set(["<=", ">=", "<>"]);
const EMPTY_TEXT = '""';
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const LEADING_SIGNS = /^[\s+-]*/;

/** How far a calculation has been read: whether an operand ends here, and how many brackets are open. */
interface Reading {
  afterOperand: boolean;
  depth: number;
}

/** A calculation read so far, with the shallowest depth of any piece but a bracket and of any value operator: a value
 *  operator as shallow as every other piece stands outside the brackets wrapping the whole body. */
interface Walk {
  reading: Reading;
  shallowest: number;
  shallowestOperator: number;
}

/** Whether `text` is a number, TRUE or FALSE, or one double-quoted text literal in either text form. */
export const isLiteralText = (text: string): boolean => isPlainLiteral(text) || (text.startsWith('"') && isLoneLiteral(text));

/** Whether an argument as written is a literal, bracketed or signed (`-5`, `("t")`). */
const isLiteralArgument = (argument: string): boolean => isLiteralText(stripOuterParens(argument.trim()).replace(LEADING_SIGNS, ""));

/** `body` with each double-quoted text, ended as the evaluator ends one, written as an empty text. */
function textsEmptied(body: string): string {
  const pieces: string[] = [];
  const state = { index: 0 };
  while (state.index < body.length) {
    const end = body[state.index] === '"' ? EVALUATOR_QUOTES(body, state.index) : state.index + 1;
    const piece = body.slice(state.index, end);
    pieces.push(piece.startsWith('"') && isLoneLiteral(piece) ? EMPTY_TEXT : piece);
    state.index = end;
  }
  return pieces.join("");
}

/** `tokens`, spaces left out, with each comparison written as two characters (`<=`) joined into one piece. */
function solidPieces(tokens: readonly FormulaToken[]): FormulaToken[] {
  const pieces: FormulaToken[] = [];
  tokens.forEach((token, index) => {
    const pair = `${tokens[index - 1]?.text ?? ""}${token.text}`;
    if (token.kind === "other" && tokens[index - 1]?.kind === "other" && COMPARISON_PAIRS.has(pair)) pieces.splice(-1, 1, { kind: "other", text: pair });
    else if (token.text.trim() !== "") pieces.push(token);
  });
  return pieces;
}

/** Whether `token` is an operand: a number, a closed text, TRUE or FALSE, or one of `parameters`. */
function isOperand(token: FormulaToken, parameters: ReadonlySet<string>): boolean {
  if (token.kind === "number") return true;
  if (token.kind === "text") return token.text === EMPTY_TEXT;
  return token.kind === "word" && (LOGICAL.test(token.text) || parameters.has(matchedForm(token.text)));
}

/** `reading` after a piece where an operand is expected, or null when the piece cannot stand there. */
function readExpectingOperand(reading: Reading, token: FormulaToken, parameters: ReadonlySet<string>): Reading | null {
  if (isOperand(token, parameters)) return { ...reading, afterOperand: true };
  if (token.text === "(") return { ...reading, depth: reading.depth + 1 };
  return SIGNS.has(token.text) ? reading : null;
}

/** `reading` after a piece that follows an operand, or null when the piece cannot stand there. */
function readAfterOperand(reading: Reading, token: FormulaToken): Reading | null {
  if (token.text === ")") return reading.depth === 0 ? null : { ...reading, depth: reading.depth - 1 };
  const isOperator = token.kind === "other" && (SIGNS.has(token.text) || BINARY_OPERATORS.has(token.text) || token.text === "%");
  return isOperator ? { afterOperand: token.text === "%", depth: reading.depth } : null;
}

/** Whether `token`, read at `reading`, is a value operator: any after an operand but a bracket, or a sign `-` before one. */
const isValueOperator = (reading: Reading, token: FormulaToken): boolean => (reading.afterOperand ? token.text !== ")" : token.text === "-");

/** `walk` after `token`, or null when the token cannot stand there. */
function walkedOn(walk: Walk, token: FormulaToken, parameters: ReadonlySet<string>): Walk | null {
  const { reading } = walk;
  const next = reading.afterOperand ? readAfterOperand(reading, token) : readExpectingOperand(reading, token, parameters);
  if (next === null) return null;
  const depth = token.text === ")" ? next.depth : reading.depth;
  const isBracket = token.text === "(" || token.text === ")";
  const shallowest = isBracket ? walk.shallowest : Math.min(walk.shallowest, depth);
  const shallowestOperator = isValueOperator(reading, token) ? Math.min(walk.shallowestOperator, depth) : walk.shallowestOperator;
  return { reading: next, shallowest, shallowestOperator };
}

/** `body` read as a calculation over `parameters`, or null when it is no well-formed one. */
function calculationWalk(body: string, parameters: ReadonlySet<string>): Walk | null {
  const start: Walk = { reading: { afterOperand: false, depth: 0 }, shallowest: Number.POSITIVE_INFINITY, shallowestOperator: Number.POSITIVE_INFINITY };
  const end = solidPieces(formulaTokens(textsEmptied(body))).reduce<Walk | null>(
    (walk, token) => (walk === null ? null : walkedOn(walk, token, parameters)),
    start,
  );
  return end !== null && end.reading.afterOperand && end.reading.depth === 0 ? end : null;
}

/** Whether a call of a LAMBDA with `body` and `parameters` (names as written), handed `argumentTexts`, is a calculation
 *  of value operators alone over literals once written in. */
export function isOperatorCall(body: string, parameters: readonly string[], argumentTexts: readonly string[]): boolean {
  const known = new Set(parameters.map(matchedForm));
  if (textsEmptied(body).includes("\\")) return false;
  const walk = calculationWalk(body, known);
  if (walk === null) return false;
  const namesParameter = formulaTokens(textsEmptied(body)).some((token) => token.kind === "word" && known.has(matchedForm(token.text)));
  return !namesParameter || (walk.shallowestOperator === walk.shallowest && argumentTexts.every(isLiteralArgument));
}
