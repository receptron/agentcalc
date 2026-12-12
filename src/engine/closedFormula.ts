/**
 * Whether a formula closes what it opens: each `(` and `{` by its own bracket, and each quoted text or
 * sheet name by its quote. Excel cannot read a formula that leaves one open (`=SUM(1,2`, `="abc`). Pure.
 */

import { otherText, type FormulaToken } from "./formulaTokens";

const CLOSING: Readonly<Record<string, string>> = { "(": ")", "{": "}" };
const CLOSERS = new Set(Object.values(CLOSING));
// A whole quoted run: a doubled quote inside stands for one, so the run ends on an odd quote.
const CLOSED_QUOTED: Readonly<Record<string, RegExp>> = { text: /^"(?:[^"]|"")*"$/su, sheet: /^'(?:[^']|'')*'$/su };

/** Whether a quoted token ends on the quote that closes it; any other token has nothing to close. */
const quoteClosed = (token: FormulaToken): boolean => CLOSED_QUOTED[token.kind]?.test(token.text) ?? true;

/** Whether every bracket in `tokens` is closed by its own kind, in order, and none is left open. */
export function bracketsClosed(tokens: readonly FormulaToken[]): boolean {
  const open: string[] = [];
  const matched = tokens.every((token) => {
    const text = otherText(token) ?? "";
    const closer = CLOSING[text];
    if (closer !== undefined) open.push(closer);
    return !CLOSERS.has(text) || open.pop() === text;
  });
  return matched && open.length === 0;
}

/** Whether `tokens` close every bracket and quote they open. */
export const formulaClosed = (tokens: readonly FormulaToken[]): boolean => tokens.every(quoteClosed) && bracketsClosed(tokens);
