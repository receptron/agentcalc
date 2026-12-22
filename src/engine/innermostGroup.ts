/**
 * The innermost of brackets that only wrap brackets: read from its outer pair, `(( (A1) ))` is `(A1)`. A bracket group
 * holding nothing but one bracket group, spaces aside, means what that group means, so a reader starting from the
 * innermost one needs no stack as deep as the brackets. Pure.
 */

import { isOther, isWhitespace, type FormulaToken } from "./formulaTokens";

export interface TokenSpan {
  readonly first: number;
  readonly last: number;
}

/** For each `(` strictly inside `group`, the index of the `)` closing it inside `group`. */
function closingBrackets(tokens: readonly FormulaToken[], { first, last }: TokenSpan): Map<number, number> {
  const closing = new Map<number, number>();
  const open: number[] = [];
  tokens.slice(first + 1, last).forEach((token, offset) => {
    if (isOther(token, "(")) open.push(first + 1 + offset);
    const opener = isOther(token, ")") ? open.pop() : undefined;
    if (opener !== undefined) closing.set(opener, first + 1 + offset);
  });
  return closing;
}

/** A lookup of the `)` closing each `(` strictly inside `group`. */
function closingLookup(tokens: readonly FormulaToken[], group: TokenSpan): (open: number) => number | undefined {
  const closing = closingBrackets(tokens, group);
  return (open) => closing.get(open);
}

/** The first token strictly inside `group` from its `from` end that is no space, or -1. */
function solidInside(tokens: readonly FormulaToken[], { first, last }: TokenSpan, from: "start" | "end"): number {
  const step = from === "start" ? 1 : -1;
  const at = { index: from === "start" ? first + 1 : last - 1 };
  while (at.index > first && at.index < last && isWhitespace(tokens[at.index] ?? { text: "" })) at.index += step;
  return at.index > first && at.index < last ? at.index : -1;
}

/** The group `group` wraps, spaces aside, when it wraps exactly one; undefined otherwise. */
function wrappedGroup(tokens: readonly FormulaToken[], group: TokenSpan, closingOf: (open: number) => number | undefined): TokenSpan | undefined {
  const [start, end] = [solidInside(tokens, group, "start"), solidInside(tokens, group, "end")];
  return start !== -1 && isOther(tokens[start], "(") && closingOf(start) === end ? { first: start, last: end } : undefined;
}

/** `group`, a `(` group from its first to its last token, read from inside every bracket pair that only wraps another.
 *  `closingOf` gives a `(`'s closing bracket where the caller already knows them, else they are found inside `group`. */
export function innermostGroup(tokens: readonly FormulaToken[], group: TokenSpan, closingOf?: (open: number) => number | undefined): TokenSpan {
  const closes = closingOf ?? closingLookup(tokens, group);
  const reached: { group: TokenSpan; inner: TokenSpan | undefined } = { group, inner: wrappedGroup(tokens, group, closes) };
  while (reached.inner !== undefined) {
    reached.group = reached.inner;
    reached.inner = wrappedGroup(tokens, reached.inner, closes);
  }
  return reached.group;
}
