/**
 * A bracket's partner and the `(` enclosing a token, found by the scan that counts brackets from it, with a memo the
 * caller keeps for one array: a far pair the caller asks to remember answers at once when looked up again, and a scan
 * back for an enclosing `(` stops at a token whose answer an earlier scan found, every bracket between closed. A lookup
 * so never reads more tokens than the plain scan. `(` pairs with `)` and `{` with `}`, each kind counted apart. Pure
 * apart from the memo maps passed in.
 */

import { isOther, type FormulaToken } from "./formulaTokens";

/** A pair closer than this is read again rather than remembered: its scan costs little more than the memo's writes. */
export const REMEMBERED_SPAN = 16;

const PARTNER_OF: Readonly<Record<string, string>> = { "(": ")", "{": "}", ")": "(", "}": "{" };

/** The partner of the bracket at `from` within `tokens`, or -1 (no bracket, or no partner inside `tokens`), found by
 *  `partnerScan`. `known` holds the far partners found before, both ways, by index plus `base`, where `tokens` starts
 *  in the array first read, and takes a far pair found now. */
export function scannedPartner(tokens: readonly FormulaToken[], from: number, known: Map<number, number>, base: number): number {
  const knownPartner = known.get(base + from);
  if (knownPartner !== undefined) return knownPartner - base >= 0 && knownPartner - base < tokens.length ? knownPartner - base : -1;
  const found = partnerScan(tokens, from);
  if (found !== -1 && Math.abs(found - from) >= REMEMBERED_SPAN) known.set(base + from, base + found).set(base + found, base + from);
  return found;
}

/** The partner of the bracket at `from` within `tokens`, or -1: depth counted in its own kind until it returns to 0. */
export function partnerScan(tokens: readonly FormulaToken[], from: number): number {
  const bracket = tokens[from];
  const partner = bracket?.kind === "other" ? PARTNER_OF[bracket.text] : undefined;
  if (bracket === undefined || partner === undefined) return -1;
  const step = bracket.text === "(" || bracket.text === "{" ? 1 : -1;
  let depth = 0;
  for (let index = from; index >= 0 && index < tokens.length; index += step) {
    if (isOther(tokens[index], bracket.text)) depth++;
    if (isOther(tokens[index], partner)) depth--;
    if (depth === 0) return index;
  }
  return -1;
}

/** The index of the nearest `(` before `at` that no `)` between closes, or -1 at the top. `known` holds the answers
 *  found before, by index: a scan reaching a token whose answer is known, with every bracket between closed, takes it. */
export function scannedEnclosing(tokens: readonly FormulaToken[], at: number, known: Map<number, number>): number {
  let depth = 0;
  for (let index = at - 1; index >= 0; index -= 1) {
    const reached = depth === 0 ? known.get(index + 1) : undefined;
    if (reached !== undefined) return remembered(known, at, reached);
    if (isOther(tokens[index], ")")) depth++;
    if (isOther(tokens[index], "(")) depth--;
    if (depth < 0) return remembered(known, at, index);
  }
  return remembered(known, at, -1);
}

const remembered = (known: Map<number, number>, at: number, enclosing: number): number => {
  known.set(at, enclosing);
  return enclosing;
};
