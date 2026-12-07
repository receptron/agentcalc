/**
 * Cell references in a formula, read whatever their case: Excel takes `=a1`, `=sum(a1:b2)` and `=$c$3` as
 * A1, A1:B2 and $C$3. Every reader in the engine matches references in upper case, so the formula is read
 * with its references upper-cased, once, before anything else sees it.
 */

import { NAME_CHARACTERS } from "./nameCharacters";

// A string literal or quoted sheet name (a doubled quote stays inside it), a word (`.` and `$` belong to it:
// `T.DIST.2T`, `$A$1`), or a run of anything else.
const TOKEN = new RegExp(String.raw`"(?:[^"]|"")*"?|'(?:[^']|'')*'?|[${NAME_CHARACTERS}$]+|[^"'${NAME_CHARACTERS}$]+`, "gu");
const WORD = new RegExp(String.raw`^[${NAME_CHARACTERS}$]+$`, "u");
const CELL = /^\$?[A-Za-z]{1,3}\$?\d+$/;
const COLUMN = /^\$?[A-Za-z]{1,3}$/;

const isWord = (token: string | undefined): boolean => token !== undefined && WORD.test(token);

/** Whether the word at `at` is a reference: a cell (`a1`), or a column on either side of a `:` whose other side
 *  is one too (`a:b`). A word before `(`, spaces allowed, is a call, and one before `!` a sheet name. */
function isReference(tokens: string[], at: number): boolean {
  const next = tokens[at + 1] ?? "";
  if (/^\s*\(/.test(next) || next.startsWith("!")) return false;
  const word = tokens[at] ?? "";
  if (CELL.test(word)) return true;
  if (!COLUMN.test(word)) return false;
  const columnAt = (index: number): boolean => COLUMN.test(tokens[index] ?? "") && !/^(?:\s*\(|!)/.test(tokens[index + 1] ?? "");
  return (next === ":" && columnAt(at + 2)) || (tokens[at - 1] === ":" && columnAt(at - 2));
}

/** `formula` with every cell and column reference in upper case; string literals, quoted sheet names, sheet
 *  names, function names and every other word are left as written. */
export function withUppercaseReferences(formula: string): string {
  const tokens = formula.match(TOKEN) ?? [];
  return tokens.map((token, at) => (isWord(token) && isReference(tokens, at) ? token.toUpperCase() : token)).join("");
}
