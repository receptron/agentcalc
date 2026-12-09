/**
 * Where each LET or LAMBDA in a formula binds its names: the call's own names and the span of text between its
 * parentheses, so a name hides another of the same spelling only inside the call that binds it. Bracket groups
 * (structured references) are read past, so their commas do not split a call's arguments. Pure.
 */

import { formulaTokens, isWhitespace, otherText, type FormulaToken } from "./formulaTokens";
import { namesBoundBy, type CallFrame } from "./offGridReferences";

/** The names one LET or LAMBDA call binds, and the text indices of its `(` and `)`. */
export interface BindingScope {
  names: ReadonlySet<string>;
  open: number;
  close: number;
}

interface PlacedToken {
  token: FormulaToken;
  at: number;
}

interface OpenCall extends CallFrame {
  open: number;
}

/** The formula's significant tokens outside bracket groups, each with where it starts. */
function placedTokens(text: string): PlacedToken[] {
  const scan = { at: 0, depth: 0 };
  return formulaTokens(text).flatMap((token) => {
    const placed = { token, at: scan.at };
    scan.at += token.text.length;
    const char = otherText(token);
    if (char === "[") scan.depth += 1;
    if (char === "]") scan.depth -= 1;
    return scan.depth === 0 && char !== "]" && !isWhitespace(token) ? [placed] : [];
  });
}

/** The call or array constant `placed` opens: a call is named by the word before its `(`. */
const callOpenedBy = (placed: PlacedToken, previous: PlacedToken | undefined): OpenCall => ({
  name: otherText(placed.token) === "(" && previous?.token.kind === "word" ? previous.token.text.toUpperCase() : null,
  args: [[]],
  open: placed.at,
});

/** The scope a closed call makes, or none when it binds no name. */
function scopeOf(call: OpenCall | undefined, close: number): BindingScope[] {
  const names = call === undefined ? [] : namesBoundBy(call);
  return call === undefined || names.length === 0 ? [] : [{ names: new Set(names), open: call.open, close }];
}

/** Every LET and LAMBDA call in `text` that binds a name, with its names uppercased. */
export function bindingScopes(text: string): BindingScope[] {
  const placed = placedTokens(text);
  const open: OpenCall[] = [];
  return placed.flatMap((each, index) => {
    const char = otherText(each.token);
    const call = open[open.length - 1];
    if (char === "(" || char === "{") open.push(callOpenedBy(each, placed[index - 1]));
    else if (char === ")" || char === "}") return scopeOf(open.pop(), each.at);
    else if (char === "," && call !== undefined) call.args.push([]);
    else call?.args[call.args.length - 1]?.push(each.token);
    return [];
  });
}

/** Whether a LET or LAMBDA around index `at` binds `name` (uppercased). */
export const isBoundAt = (scopes: readonly BindingScope[], name: string, at: number): boolean =>
  scopes.some((scope) => scope.open < at && at < scope.close && scope.names.has(name));
