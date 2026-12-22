/**
 * Each bracket's partner in a token array, found in one scan: `(` pairs with `)` and `{` with `}`, each kind counted
 * apart from the other, as a scan from either bracket counting only its own kind pairs them. A bracket left unpaired
 * has no partner. Pure.
 */

import type { FormulaToken } from "./formulaTokens";

/** For each token's index, the index of its partner bracket, both ways; -1 for a token that is none. */
export function bracketPartners(tokens: readonly FormulaToken[]): Int32Array {
  const partners = new Int32Array(tokens.length).fill(-1);
  const round: number[] = [];
  const curly: number[] = [];
  tokens.forEach((token, index) => {
    if (token.kind !== "other") return;
    if (token.text === "(") round.push(index);
    if (token.text === "{") curly.push(index);
    const at = token.text === ")" ? round.pop() : token.text === "}" ? curly.pop() : undefined;
    if (at === undefined) return;
    partners[at] = index;
    partners[index] = at;
  });
  return partners;
}

/** For each index, the index of the nearest `(` before it that no `)` between closes, or -1 at the top. */
export function enclosingOpens(tokens: readonly FormulaToken[]): number[] {
  const open: number[] = [];
  return tokens.map((token, index) => {
    const enclosing = open.at(-1) ?? -1;
    if (token.kind === "other" && token.text === "(") open.push(index);
    if (token.kind === "other" && token.text === ")") open.pop();
    return enclosing;
  });
}
