/**
 * Which tokens of a formula stand in an operand a reference operator joins, `:` or the space that intersects: the
 * reference, bracket or call on each side of every such operator not inside a reference already read whole. Pure.
 */

import { isOther, isWhitespace, type FormulaToken } from "./formulaTokens";

/** The tokens `from` up to `to` read as one piece (a reference, or a single token). */
export interface TokenPiece {
  from: number;
  to: number;
}

const OPERAND_PREFIXES: ReadonlySet<string> = new Set(["@", "+", "-"]);
const NO_PARTNER = -1;

const isBlankAt = (tokens: readonly FormulaToken[], index: number): boolean => {
  const token = tokens[index];
  return token !== undefined && isWhitespace(token);
};

const solidBefore = (tokens: readonly FormulaToken[], index: number): number => {
  const at = { index: index - 1 };
  while (isBlankAt(tokens, at.index)) at.index -= 1;
  return at.index;
};

const solidAfter = (tokens: readonly FormulaToken[], index: number): number => {
  const at = { index: index + 1 };
  while (isBlankAt(tokens, at.index)) at.index += 1;
  return at.index;
};

/** For each `(` and `)` the index of its partner, NO_PARTNER where it has none. */
function bracketPartners(tokens: readonly FormulaToken[]): Int32Array {
  const partners = new Int32Array(tokens.length).fill(NO_PARTNER);
  const open: number[] = [];
  tokens.forEach((token, index) => {
    if (isOther(token, "(")) open.push(index);
    const opened = isOther(token, ")") ? open.pop() : undefined;
    if (opened === undefined) return;
    partners[opened] = index;
    partners[index] = opened;
  });
  return partners;
}

/** Each token's piece, as the start and end of the piece holding it. */
function pieceBounds(pieces: readonly TokenPiece[], length: number): { starts: Int32Array; ends: Int32Array } {
  const starts = new Int32Array(length);
  const ends = new Int32Array(length);
  pieces.forEach(({ from, to }) => {
    starts.fill(from, from, to);
    ends.fill(to, from, to);
  });
  return { starts, ends };
}

interface Reading {
  tokens: readonly FormulaToken[];
  partners: Int32Array;
  starts: Int32Array;
  ends: Int32Array;
}

/** Where the bracketed groups closing at `close`, and any before it they call (`LAMBDA(x,x)(A1)`), start, with the name
 *  calling the first; an unmatched bracket takes the formula's start. */
function groupStart({ tokens, partners }: Reading, close: number): number {
  const at = { index: close };
  while (isOther(tokens[at.index], ")")) {
    const open = partners[at.index] ?? NO_PARTNER;
    if (open === NO_PARTNER) return 0;
    const before = solidBefore(tokens, open);
    if (before < 0 || !(isOther(tokens[before], ")") || tokens[before]?.kind === "word")) return open;
    at.index = before;
  }
  return at.index;
}

/** Where the operand ending just before the `:` at `colon` starts, any `%` after it taken with it. */
function operandStart(reading: Reading, colon: number): number {
  const last = { index: solidBefore(reading.tokens, colon) };
  while (isOther(reading.tokens[last.index], "%")) last.index = solidBefore(reading.tokens, last.index);
  return operandStartAt(reading, last.index, colon);
}

/** Where the operand whose last solid token is `last` starts, `colon` itself where nothing stands before it. */
function operandStartAt(reading: Reading, last: number, colon: number): number {
  if (last < 0) return colon;
  return isOther(reading.tokens[last], ")") ? groupStart(reading, last) : (reading.starts[last] ?? last);
}

/** Where the bracketed groups opening at `open`, and any after them calling the result, end; an unmatched bracket takes
 *  the formula's end. */
function groupEnd({ tokens, partners }: Reading, open: number): number {
  const at = { index: open };
  while (isOther(tokens[at.index], "(")) {
    const close = partners[at.index] ?? NO_PARTNER;
    if (close === NO_PARTNER) return tokens.length;
    at.index = solidAfter(tokens, close);
    if (!isOther(tokens[at.index], "(")) return close + 1;
  }
  return at.index;
}

/** Where the operand starting just after the `:` at `colon` ends, its prefixes and any call or bracket taken whole. */
function operandEnd(reading: Reading, colon: number): number {
  const { tokens, ends } = reading;
  const first = { index: solidAfter(tokens, colon) };
  while (tokens[first.index]?.kind === "other" && OPERAND_PREFIXES.has(tokens[first.index]?.text ?? "")) first.index = solidAfter(tokens, first.index);
  const token = tokens[first.index];
  if (token === undefined) return tokens.length;
  const named = token.kind === "word" && isOther(tokens[solidAfter(tokens, first.index)], "(");
  const open = named ? solidAfter(tokens, first.index) : first.index;
  return isOther(tokens[open], "(") ? groupEnd(reading, open) : (ends[first.index] ?? first.index + 1);
}

/** Whether the operand-like token at `index` may end an operand (`)`, a word, a number) or, `opening`, start one. */
const standsInOperand = (tokens: readonly FormulaToken[], index: number, opening: boolean): boolean => {
  const token = tokens[index];
  if (token === undefined) return false;
  return token.kind !== "other" || isOther(token, opening ? "(" : ")") || (opening && isOther(token, "@"));
};

/** Whether the token at `index` joins references: a `:`, or a space between two operands, which intersects them; a
 *  space between a name and `(` is a call's. */
function joinsReferences(tokens: readonly FormulaToken[], index: number): boolean {
  const token = tokens[index];
  if (token === undefined || !isWhitespace(token)) return isOther(token, ":");
  const [before, after] = [solidBefore(tokens, index), solidAfter(tokens, index)];
  if (tokens[before]?.kind === "word" && isOther(tokens[after], "(")) return false;
  return standsInOperand(tokens, before, false) && standsInOperand(tokens, after, true);
}

/** Whether each token stands in an operand a reference operator between `pieces` joins, `pieces` covering every token in order. */
export function rangeJoinedTokens(tokens: readonly FormulaToken[], pieces: readonly TokenPiece[]): boolean[] {
  const { starts, ends } = pieceBounds(pieces, tokens.length);
  const reading: Reading = { tokens, partners: bracketPartners(tokens), starts, ends };
  const marks = new Int32Array(tokens.length + 1);
  tokens.forEach((_, index) => {
    if (starts[index] !== index || !joinsReferences(tokens, index)) return;
    marks[operandStart(reading, index)] += 1;
    marks[operandEnd(reading, index)] -= 1;
  });
  const depth = { value: 0 };
  return tokens.map((_, index) => {
    depth.value += marks[index] ?? 0;
    return depth.value > 0;
  });
}
