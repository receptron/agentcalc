/**
 * Whether a LAMBDA's body is a calculation of value operators alone over literals (`1+2`, `-1`, `"a"&"b"`, `2%`), naming
 * none of its parameters, so that its call answers a value whatever the call writes. The body is read once as a stream
 * of tokens, and these are the only tokens permitted: a number, a double-quoted text closed as the evaluator closes one,
 * TRUE or FALSE, a value operator (`+ - * / ^ & = <> < > <= >= %`, the longest read first) and a space. They read as one
 * well-formed calculation, two operands never side by side (a space between them intersects). Anything else, a parameter
 * or a bracket among them, refuses the body.
 * Pure.
 */

type TokenKind = "space" | "operand" | "word" | "operator";

interface Token {
  kind: TokenKind;
  text: string;
}

const TOKEN_KINDS: readonly TokenKind[] = ["space", "operand", "word", "operator"];
const NUMBER = String.raw`(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?`;
const EVALUATOR_TEXT = String.raw`"(?:[^"\\]|\\.)*"`;
// No parameter and no bracket: the valid twin's call brackets an argument and keeps brackets where #NAME? holds none,
// and readers cap bracket depth.
const TOKEN = new RegExp(
  String.raw`(?<space>\s+)|(?<operand>${NUMBER}|${EVALUATOR_TEXT})|(?<word>[\p{L}_][\p{L}\p{N}_.]*)|(?<operator><>|<=|>=|[-+*/^&=<>%])`,
  "iuy",
);
const SIGNS = new Set(["+", "-"]);
const LOGICAL = /^(?:TRUE|FALSE)$/i;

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

/** Whether `token` is an operand: a number, a closed text, TRUE or FALSE. */
const isOperand = (token: Token): boolean => token.kind === "operand" || (token.kind === "word" && LOGICAL.test(token.text));

/** Whether `token` can stand after a calculation read so far: an operand or a sign where an operand is expected, an
 *  operator after one. */
const canFollow = (afterOperand: boolean, token: Token): boolean =>
  afterOperand ? token.kind === "operator" : isOperand(token) || (token.kind === "operator" && SIGNS.has(token.text));

/** Whether an operand ends the calculation once `token` is read after it. */
const endsWithOperand = (afterOperand: boolean, token: Token): boolean => (afterOperand ? token.text === "%" : isOperand(token));

/** Whether `body` is a calculation of value operators alone over literals. */
export function isConstantCalculation(body: string): boolean {
  const tokens = bodyTokens(body);
  const end = tokens?.reduce<boolean | null>(
    (afterOperand, token) => (afterOperand === null || !canFollow(afterOperand, token) ? null : endsWithOperand(afterOperand, token)),
    false,
  );
  return end === true;
}
