/**
 * Whether a call of a LAMBDA, written in, is a calculation of value operators alone over literals (`1+2`, `(5)*2`,
 * `"a"&"b"`), so that it answers a value and holds no reference, union, sheet, array, error literal, call, draw or name.
 * The body is read once as a stream of tokens, and these are the only tokens permitted: a number, a double-quoted text
 * closed as the evaluator closes one, TRUE or FALSE, one of the parameters, a value operator (`+ - * / ^ & = <> < > <= >=
 * %`, the longest read first), a bracket and a space. Anything else refuses the call. Further:
 * - the tokens read as one well-formed calculation, two operands never side by side (a space between them intersects);
 * - a body naming a parameter has a value operator outside the brackets wrapping it whole, other than a sign `+`, and
 *   every argument the call writes is signs and one literal, unbracketed: an argument of any other kind would be read in
 *   the parameter's place. An optional parameter the call leaves out is filled with the engine's omission marker, which
 *   holds no reference, union, sheet or draw either.
 * Pure.
 */

import { matchedForm } from "./boundNames";
import { isPlainLiteral } from "./drawnChoiceDecider";
import { isLoneLiteral } from "./stringLiterals";

type TokenKind = "space" | "operand" | "word" | "operator" | "open" | "close";

interface Token {
  kind: TokenKind;
  text: string;
}

const TOKEN_KINDS: readonly TokenKind[] = ["space", "operand", "word", "operator", "open", "close"];
const NUMBER = String.raw`(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?`;
const EVALUATOR_TEXT = String.raw`"(?:[^"\\]|\\.)*"`;
const TOKEN = new RegExp(
  String.raw`(?<space>\s+)|(?<operand>${NUMBER}|${EVALUATOR_TEXT})|(?<word>[\p{L}_][\p{L}\p{N}_.]*)|(?<operator><>|<=|>=|[-+*/^&=<>%])|(?<open>\()|(?<close>\))`,
  "iuy",
);
const LITERAL_ARGUMENT = new RegExp(String.raw`^[\s+-]*(?:${NUMBER}|${EVALUATOR_TEXT}|TRUE|FALSE)\s*$`, "i");
const SIGNS = new Set(["+", "-"]);
const LOGICAL = /^(?:TRUE|FALSE)$/i;

/** How far a calculation has been read: whether an operand ends here, and how many brackets are open. */
interface Reading {
  afterOperand: boolean;
  depth: number;
}

/** A calculation read so far, with the shallowest depth of any token but a bracket and of any value operator (a value
 *  operator as shallow as every other token stands outside the brackets wrapping the whole body), and whether it names
 *  a parameter. */
interface Walk {
  reading: Reading;
  shallowest: number;
  shallowestOperator: number;
  namesParameter: boolean;
}

/** Whether `text` is a number, TRUE or FALSE, or one double-quoted text literal in either text form. */
export const isLiteralText = (text: string): boolean => isPlainLiteral(text) || (text.startsWith('"') && isLoneLiteral(text));

/** The token a match of TOKEN read. */
function tokenOf(match: RegExpExecArray): Token {
  const groups = match.groups ?? {};
  return { kind: TOKEN_KINDS.find((kind) => groups[kind] !== undefined) ?? "space", text: match[0] };
}

/** `body`'s tokens, spaces left out, or null where a piece of it is no permitted token. */
function bodyTokens(body: string): Token[] | null {
  const pattern = new RegExp(TOKEN);
  const tokens: Token[] = [];
  while (pattern.lastIndex < body.length) {
    const match = pattern.exec(body);
    if (match === null) return null;
    const token = tokenOf(match);
    if (token.kind !== "space") tokens.push(token);
  }
  return tokens;
}

const isParameter = (token: Token, parameters: ReadonlySet<string>): boolean => token.kind === "word" && parameters.has(matchedForm(token.text));

/** Whether `token` is an operand: a number, a closed text, TRUE or FALSE, or one of `parameters`. */
const isOperand = (token: Token, parameters: ReadonlySet<string>): boolean =>
  token.kind === "operand" || (token.kind === "word" && LOGICAL.test(token.text)) || isParameter(token, parameters);

/** `reading` after a token where an operand is expected, or null when the token cannot stand there. */
function readExpectingOperand(reading: Reading, token: Token, parameters: ReadonlySet<string>): Reading | null {
  if (isOperand(token, parameters)) return { ...reading, afterOperand: true };
  if (token.kind === "open") return { ...reading, depth: reading.depth + 1 };
  return token.kind === "operator" && SIGNS.has(token.text) ? reading : null;
}

/** `reading` after a token that follows an operand, or null when the token cannot stand there. */
function readAfterOperand(reading: Reading, token: Token): Reading | null {
  if (token.kind === "close") return reading.depth === 0 ? null : { ...reading, depth: reading.depth - 1 };
  return token.kind === "operator" ? { afterOperand: token.text === "%", depth: reading.depth } : null;
}

/** Whether `token`, read at `reading`, is a value operator: any operator after an operand, or a sign `-` before one. */
const isValueOperator = (reading: Reading, token: Token): boolean => token.kind === "operator" && (reading.afterOperand || token.text === "-");

/** `walk` after `token`, or null when the token cannot stand there. */
function walkedOn(walk: Walk, token: Token, parameters: ReadonlySet<string>): Walk | null {
  const { reading } = walk;
  const next = reading.afterOperand ? readAfterOperand(reading, token) : readExpectingOperand(reading, token, parameters);
  if (next === null) return null;
  const isBracket = token.kind === "open" || token.kind === "close";
  return {
    reading: next,
    shallowest: isBracket ? walk.shallowest : Math.min(walk.shallowest, reading.depth),
    shallowestOperator: isValueOperator(reading, token) ? Math.min(walk.shallowestOperator, reading.depth) : walk.shallowestOperator,
    namesParameter: walk.namesParameter || isParameter(token, parameters),
  };
}

/** `tokens` read as a calculation over `parameters`, or null when they are no well-formed one. */
function calculationWalk(tokens: readonly Token[], parameters: ReadonlySet<string>): Walk | null {
  const start: Walk = {
    reading: { afterOperand: false, depth: 0 },
    shallowest: Number.POSITIVE_INFINITY,
    shallowestOperator: Number.POSITIVE_INFINITY,
    namesParameter: false,
  };
  const end = tokens.reduce<Walk | null>((walk, token) => (walk === null ? null : walkedOn(walk, token, parameters)), start);
  return end !== null && end.reading.afterOperand && end.reading.depth === 0 ? end : null;
}

/** Whether every argument a call writes is signs and one literal, unbracketed (`-5`, `"t"`). */
export const areLiteralArguments = (argumentTexts: readonly string[]): boolean => argumentTexts.every((argument) => LITERAL_ARGUMENT.test(argument));

/** Whether the call with `argumentList` (its brackets left out) writes literals alone, `split` reading the list into
 *  arguments at most once however often the answer is asked. */
export function literalArgumentsAsked(argumentList: string, split: (list: string) => readonly string[]): () => boolean {
  const known: { literal?: boolean } = {};
  return () => (known.literal ??= areLiteralArguments(split(argumentList)));
}

/** Whether a call of a LAMBDA with `body` and `parameters` (names as written) is a calculation of value operators alone
 *  over literals once written in; `areLiteralArguments` is asked only of a body naming a parameter. */
export function isOperatorCall(body: string, parameters: readonly string[], areLiteralArguments: () => boolean): boolean {
  const tokens = bodyTokens(body);
  const walk = tokens === null ? null : calculationWalk(tokens, new Set(parameters.map(matchedForm)));
  if (walk === null) return false;
  const isOutsideBrackets = walk.shallowestOperator === walk.shallowest;
  return !walk.namesParameter || (isOutsideBrackets && areLiteralArguments());
}
