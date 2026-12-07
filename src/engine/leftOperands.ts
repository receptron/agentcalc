/**
 * The operands that hang to the left of a place in a formula: what Excel evaluates before the operand
 * written there. Excel evaluates an operator's left side first and answers its error when it has one,
 * so among several errors the one in the earliest of these operands wins (`=1/0+NA()` is #DIV/0!).
 *
 * They are what a precedence parse of the text before the place leaves on its operand stack: in
 * `1+2*3-4/X` they are `1+2*3` and `4`. A text this parse does not follow gives null.
 */

import { errorLengthAt } from "./errorLiterals";
import { endOfStringLiteral } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { NAME_CHARACTERS } from "./nameCharacters";

export interface Span {
  start: number;
  end: number;
}
interface Token extends Span {
  kind: "operand" | "binary" | "unary" | "open";
  precedence: number;
}
interface Stacks {
  operands: Span[];
  operators: Token[];
}

const UNARY_PRECEDENCE = 6;
const BINARY_PRECEDENCE: Record<string, number> = { "^": 5, "*": 4, "/": 4, "+": 3, "-": 3, "&": 2, "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1 };
const OPERATOR_AT = /<>|<=|>=|[\^*/+\-&=<>]/y;
const NAME_CHAR = new RegExp(String.raw`[${NAME_CHARACTERS}$!:]`, "u");
const BARE_EXPONENT = /^(?:\d+\.?\d*|\.\d+)[eE]$/;
const CLOSING: Record<string, string> = { "(": ")", "{": "}" };

/** Index just past the bracket pair that opens at `start`, or -1 when it does not close in `text`. */
function endOfBrackets(text: string, start: number): number {
  const open = text[start] ?? "";
  const depth = { value: 0 };
  const close = Array.from({ length: text.length - start }, (_, offset) => start + offset).find((index) => {
    if (text[index] === open) depth.value++;
    if (text[index] === CLOSING[open]) depth.value--;
    return depth.value === 0;
  });
  return close === undefined ? -1 : close + 1;
}

/** Length of the operand piece at `index` (a literal, an error value, brackets that close, a name
 *  character, the sign of an exponent), 0 when none is there, -1 for brackets that do not close. */
function pieceLengthAt(text: string, index: number, operandStart: number): number {
  const char = text[index] ?? "";
  if (char === '"' || char === "'") return endOfStringLiteral(text, index) - index;
  if (char === "#") return errorLengthAt(text, index);
  if (char === "(" || char === "{") return endOfBrackets(text, index) === -1 ? -1 : endOfBrackets(text, index) - index;
  if (NAME_CHAR.test(char)) return 1;
  const isExponentSign = (char === "+" || char === "-") && BARE_EXPONENT.test(text.slice(operandStart, index));
  return isExponentSign ? 1 : 0;
}

/** Where the operand that starts at `start` ends, or -1 when it holds brackets that do not close. */
function endOfOperand(text: string, start: number): number {
  const cursor = { at: start };
  while (cursor.at < text.length) {
    const length = pieceLengthAt(text, cursor.at, start);
    if (length === -1) return -1;
    if (length === 0) return cursor.at;
    cursor.at += length;
  }
  return cursor.at;
}

/** The token at `index` when an operand is expected there, or null when none can stand there. */
function tokenExpectingOperand(text: string, index: number): Token | null {
  const char = text[index] ?? "";
  if (char === "+" || char === "-") return { kind: "unary", start: index, end: index + 1, precedence: UNARY_PRECEDENCE };
  if (char === "(" && endOfBrackets(text, index) === -1) return { kind: "open", start: index, end: index + 1, precedence: 0 };
  const end = endOfOperand(text, index);
  return end <= index ? null : { kind: "operand", start: index, end, precedence: 0 };
}

/** The binary operator at `index`, or null when none is there. */
function binaryAt(text: string, index: number): Token | null {
  OPERATOR_AT.lastIndex = index;
  const written = OPERATOR_AT.exec(text)?.[0];
  return written === undefined ? null : { kind: "binary", start: index, end: index + written.length, precedence: BINARY_PRECEDENCE[written] ?? 0 };
}

/** The tokens of `text`, or null when it does not end where an operand is expected. */
function tokensOf(text: string): Token[] | null {
  const tokens: Token[] = [];
  const cursor = { at: 0, expectsOperand: true };
  while (cursor.at < text.length) {
    if (/\s/.test(text[cursor.at] ?? "")) {
      cursor.at += 1;
      continue;
    }
    const token = cursor.expectsOperand ? tokenExpectingOperand(text, cursor.at) : binaryAt(text, cursor.at);
    if (token === null) return null;
    tokens.push(token);
    cursor.expectsOperand = token.kind !== "operand";
    cursor.at = token.end;
  }
  return cursor.expectsOperand ? tokens : null;
}

/** `stacks` with the operator on top applied to its operands, as one operand. */
function reducedOnce({ operands, operators }: Stacks): Stacks {
  const operator = operators.at(-1);
  const arity = operator?.kind === "binary" ? 2 : 1;
  const taken = operands.slice(-arity);
  const start = operator?.kind === "unary" ? operator.start : (taken[0]?.start ?? 0);
  const end = taken.at(-1)?.end ?? 0;
  return { operands: [...operands.slice(0, -arity), { start, end }], operators: operators.slice(0, -1) };
}

/** `stacks` with every operator on top that binds at least as tightly as `precedence` applied. */
function reducedDownTo(stacks: Stacks, precedence: number): Stacks {
  const top = stacks.operators.at(-1);
  const applies = top !== undefined && top.kind !== "open" && top.precedence >= precedence;
  return applies ? reducedDownTo(reducedOnce(stacks), precedence) : stacks;
}

/** `stacks` after `token`: an operand pushed, a binary operator pushed once the tighter ones apply. */
function afterToken(stacks: Stacks, token: Token): Stacks {
  if (token.kind === "operand") return { ...stacks, operands: [...stacks.operands, token] };
  const reduced = token.kind === "binary" ? reducedDownTo(stacks, token.precedence) : stacks;
  return { ...reduced, operators: [...reduced.operators, token] };
}

/** The spans of the operands Excel evaluates before the one written at the end of `prefix`, in
 *  order, or null when the text before it is not one this parse follows. */
export function operandsLeftOf(prefix: string): Span[] | null {
  const tokens = tokensOf(blankedLiterals(prefix));
  if (tokens === null) return null;
  return tokens.reduce<Stacks>(afterToken, { operands: [], operators: [] }).operands;
}
