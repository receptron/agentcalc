/**
 * A range chain naming a sheet on a part after its first (`A1:Sheet2!B2`, `Sheet2!C3:D4:Sheet2!E4`). Excel 365
 * carries a sheet named on one part to the bare parts, so the chain is written with the sheet named once at its
 * front (`Sheet2!A1:B2`); `#REF!` where two parts name different sheets or ends of two kinds (`A1:Sheet2!B`), and a
 * part's error where one is an error (`A1:Sheet2!#REF!`). A chain with a part that is no reference (`TRUE:Sheet2!A1`)
 * is left as written. Left so, a chain of references had the engine read the sheet's name as a column
 * (`Sheet2` as column SHEET). Pure.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { endKind, referenceRuns, withRunsReplaced } from "./referenceRuns";
import { sameSheetName } from "./sheetNames";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const REF_ERROR = "#REF!";

export interface ChainPart {
  sheet: string | null;
  end: FormulaToken;
}

/** One `:`-separated part: a lone end, or a sheet's name, `!` and an end; null for anything else. */
function chainPart(tokens: readonly FormulaToken[]): ChainPart | null {
  const [first, bang, end] = tokens;
  if (tokens.length === 1 && first !== undefined) return { sheet: null, end: first };
  const named = first?.kind === "word" || first?.kind === "sheet";
  return tokens.length === 3 && named && isOther(bang, "!") && end !== undefined ? { sheet: first.text, end } : null;
}

/** A run's parts between its `:`s; null when one is not a part. */
export function partsOf(run: readonly FormulaToken[]): ChainPart[] | null {
  const colons = run.flatMap((token, index) => (isOther(token, ":") ? [index] : []));
  const groups = [-1, ...colons].map((colon, index) => run.slice(colon + 1, colons[index] ?? run.length));
  const parts = groups.map(chainPart);
  return parts.every((part): part is ChainPart => part !== null) ? parts : null;
}

/** Whether a part after a run's first names a sheet; a chain without one is left as written. */
function namesSheetAfterFirstPart(run: readonly FormulaToken[]): boolean {
  const colon = run.findIndex((token) => isOther(token, ":"));
  return colon !== -1 && run.slice(colon).some((token) => isOther(token, "!"));
}

/** The sheet name as the workbook would read it: a quoted name without its quotes, a doubled quote as one. */
export const unquoted = (written: string): string => (written.startsWith("'") ? written.slice(1, -1).replaceAll("''", "'") : written);

/** What a chain is written as, or null to leave it: one naming no sheet after its first part, or a span of sheets
 *  (`Jan:Mar!A1`, `Jan:Mar!A1:A3`). */
export function chainOnOneSheet(parts: readonly ChainPart[], isSheetName: (name: string) => boolean): string | null {
  const [first] = parts;
  if (first === undefined || parts.slice(1).every((part) => part.sheet === null)) return null;
  if (first.sheet === null && parts[1]?.sheet !== null && isSheetName(first.end.text)) return null;
  const error = parts.find((part) => part.end.kind === "error");
  if (error !== undefined) return error.end.text;
  const kinds = new Set(parts.map((part) => endKind(part.end.text)));
  if (kinds.has(null)) return null;
  if (kinds.size > 1) return REF_ERROR;
  const sheets = parts.flatMap((part) => (part.sheet === null ? [] : [part.sheet]));
  const [sheet = ""] = sheets;
  if (!sheets.every((other) => sameSheetName(unquoted(other), unquoted(sheet)))) return REF_ERROR;
  return `${sheet}!${parts.map((part) => part.end.text).join(":")}`;
}

/** `body` (a formula without its `=`) with each range chain that names a sheet after its first part written with
 *  that sheet once at its front; `isSheetName` tells a span of sheets (`Jan:Mar!A1`) from a chain. */
export function withRangeChainsOnOneSheet(body: string, isSheetName: (name: string) => boolean, read?: readonly FormulaToken[]): string {
  if (!body.includes("!") || !body.includes(":")) return body;
  const tokens = read ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const replacements = new Map<number, { last: number; text: string }>();
  referenceRuns(tokens).forEach(([first, last]) => {
    const run = tokens.slice(first, last + 1);
    const parts = namesSheetAfterFirstPart(run) ? partsOf(run) : null;
    const text = parts === null ? null : chainOnOneSheet(parts, isSheetName);
    if (text !== null) replacements.set(first, { last, text });
  });
  return replacements.size === 0 ? body : withRunsReplaced(tokens, replacements);
}
