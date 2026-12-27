/**
 * A formula's spoken tokens (its evaluator-form tokens without spaces), and the call whose bracket holds each. Pure.
 */

import { type FormulaToken } from "./formulaTokens";
import { evaluatorFormTokens } from "./evaluatorFormTokens";

export const isSpace = (token: FormulaToken): boolean => token.kind === "other" && token.text.trim() === "";

/** `text`'s tokens without the spaces between them. */
export const spokenTokens = (text: string): FormulaToken[] => evaluatorFormTokens(text).filter((token) => !isSpace(token));

/** `text`'s spoken tokens outside bracket groups (structured references), whose commas and brackets split no call. */
export function spokenOutsideBrackets(text: string): FormulaToken[] {
  const scan = { depth: 0 };
  return spokenTokens(text).filter((token) => {
    if (token.text === "[") scan.depth += 1;
    const outside = scan.depth === 0;
    if (token.text === "]") scan.depth = Math.max(0, scan.depth - 1);
    return outside;
  });
}

/** The call whose bracket holds a token, and which of its arguments the token is in. */
export interface EnclosingCall {
  callee: string;
  place: number;
}

/** The call whose bracket holds each token, in one pass; callee "" outside any call's bracket or inside braces. */
export function enclosingCalls(tokens: readonly FormulaToken[]): EnclosingCall[] {
  const open: EnclosingCall[] = [];
  return tokens.map((token, at) => {
    const inner = open.at(-1);
    const enclosing = { callee: inner?.callee ?? "", place: inner?.place ?? 0 };
    if (token.text === "," && inner) inner.place += 1;
    if (token.text === "(" || token.text === "{") open.push({ callee: token.text === "(" ? calleeBefore(tokens, at) : "", place: 0 });
    if (token.text === ")" || token.text === "}") open.pop();
    return enclosing;
  });
}

const calleeBefore = (tokens: readonly FormulaToken[], at: number): string =>
  tokens[at - 1]?.kind === "word" ? (tokens[at - 1]?.text.toUpperCase() ?? "") : "";
