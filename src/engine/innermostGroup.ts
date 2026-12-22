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
export function closingBrackets(tokens: readonly FormulaToken[], { first, last }: TokenSpan): Map<number, number> {
  const closing = new Map<number, number>();
  const open: number[] = [];
  tokens.slice(first + 1, last).forEach((token, offset) => {
    if (isOther(token, "(")) open.push(first + 1 + offset);
    const opener = isOther(token, ")") ? open.pop() : undefined;
    if (opener !== undefined) closing.set(opener, first + 1 + offset);
  });
  return closing;
}

/** The first token strictly inside `group` from its `from` end that is no space, or -1. */
function solidInside(tokens: readonly FormulaToken[], { first, last }: TokenSpan, from: "start" | "end"): number {
  const step = from === "start" ? 1 : -1;
  const at = { index: from === "start" ? first + 1 : last - 1 };
  while (at.index > first && at.index < last && isWhitespace(tokens[at.index] ?? { text: "" })) at.index += step;
  return at.index > first && at.index < last ? at.index : -1;
}

/** The group `group` wraps, spaces aside, when it wraps exactly one; undefined otherwise. `closing` holds the pairs
 *  inside `group`, as `closingBrackets` reads them. */
export function wrappedGroup(tokens: readonly FormulaToken[], group: TokenSpan, closing: ReadonlyMap<number, number>): TokenSpan | undefined {
  const [start, end] = [solidInside(tokens, group, "start"), solidInside(tokens, group, "end")];
  return start !== -1 && isOther(tokens[start], "(") && closing.get(start) === end ? { first: start, last: end } : undefined;
}

/** `group`, a `(` group from its first to its last token, read from inside every bracket pair that only wraps another;
 *  `closing` may hold the pairs of an enclosing group. */
export function innermostGroup(
  tokens: readonly FormulaToken[],
  group: TokenSpan,
  closing: ReadonlyMap<number, number> = closingBrackets(tokens, group),
): TokenSpan {
  const reached: { group: TokenSpan; inner: TokenSpan | undefined } = { group, inner: wrappedGroup(tokens, group, closing) };
  while (reached.inner !== undefined) {
    reached.group = reached.inner;
    reached.inner = wrappedGroup(tokens, reached.inner, closing);
  }
  return reached.group;
}
