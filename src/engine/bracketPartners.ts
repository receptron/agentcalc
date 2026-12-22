/**
 * A bracket's partner and the `(` enclosing a token, found by the scan that counts brackets from it and remembered in
 * a memo the caller keeps for one array: a bracket looked up again answers at once, and a scan back for an enclosing
 * `(` that reaches a token whose answer is known, every bracket between closed, takes that answer. A lookup so never
 * reads more tokens than the plain scan. `(` pairs with `)` and `{` with `}`, each kind counted apart. Pure apart from
 * the memo maps passed in.
 */

import { isOther, type FormulaToken } from "./formulaTokens";

/** A pair closer than this is cheaper to read again than to remember, so only farther pairs go into a memo. */
export const REMEMBERED_SPAN = 16;

const PARTNER_OF: Readonly<Record<string, string>> = { "(": ")", "{": "}", ")": "(", "}": "{" };

/** The partner of the bracket at `from` within `tokens`, or -1 (no bracket, or no partner inside `tokens`). `known`
 *  holds partners found before, both ways, by index plus `base`, where `tokens` starts in the array first read. */
export function scannedPartner(tokens: readonly FormulaToken[], from: number, known: Map<number, number>, base: number): number {
  const bracket = tokens[from];
  const partner = bracket?.kind === "other" ? PARTNER_OF[bracket.text] : undefined;
  if (bracket === undefined || partner === undefined) return -1;
  const knownPartner = known.get(base + from);
  if (knownPartner !== undefined) return knownPartner - base >= 0 && knownPartner - base < tokens.length ? knownPartner - base : -1;
  const found = scanToPartner(tokens, from, partner);
  if (found !== -1 && Math.abs(found - from) >= REMEMBERED_SPAN) known.set(base + from, base + found).set(base + found, base + from);
  return found;
}

/** The plain scan of `scannedPartner`: depth counted in its own kind until it returns to 0. */
function scanToPartner(tokens: readonly FormulaToken[], from: number, partner: string): number {
  const opening = tokens[from]?.text ?? "";
  const step = opening === "(" || opening === "{" ? 1 : -1;
  const depth = { value: 0 };
  for (let index = from; index >= 0 && index < tokens.length; index += step) {
    if (isOther(tokens[index], opening)) depth.value += 1;
    if (isOther(tokens[index], partner)) depth.value -= 1;
    if (depth.value === 0) return index;
  }
  return -1;
}

/** The index of the nearest `(` before `at` that no `)` between closes, or -1 at the top. `known` holds the answers
 *  found before, by index: a scan reaching a token whose answer is known, with every bracket between closed, takes it. */
export function scannedEnclosing(tokens: readonly FormulaToken[], at: number, known: Map<number, number>): number {
  const depth = { value: 0 };
  for (let index = at - 1; index >= 0; index -= 1) {
    const reached = depth.value === 0 ? known.get(index + 1) : undefined;
    if (reached !== undefined) return remembered(known, at, reached);
    if (isOther(tokens[index], ")")) depth.value += 1;
    if (isOther(tokens[index], "(")) depth.value -= 1;
    if (depth.value < 0) return remembered(known, at, index);
  }
  return remembered(known, at, -1);
}

const remembered = (known: Map<number, number>, at: number, enclosing: number): number => {
  known.set(at, enclosing);
  return enclosing;
};
