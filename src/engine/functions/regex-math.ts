/**
 * The rules of REGEXTEST, REGEXEXTRACT and REGEXREPLACE. Excel reads PCRE2 patterns; these run on
 * JavaScript's RegExp, with PCRE2's leading `(?i)` and `(?P<name>…)` written into it. What JavaScript
 * does not know (possessive quantifiers, atomic groups, `\A`, `\Z`) is an invalid pattern, #VALUE!.
 */

import { NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";

/** case_sensitivity and return_mode, as Excel numbers them. */
export const CASE_SENSITIVE = 0;
export const CASE_INSENSITIVE = 1;
export const FIRST_MATCH = 0;
export const ALL_MATCHES = 1;
export const FIRST_MATCH_GROUPS = 2;

const LEADING_IGNORE_CASE = /^\(\?i\)/;

/** `pattern` as a RegExp that finds every match, or null when it is not a pattern. Unicode mode first,
 *  so `.` takes a whole character; a pattern only the older mode reads (`\-` outside a class) next. */
export function compiledPattern(pattern: string, ignoreCase: boolean): RegExp | null {
  const inlineIgnoreCase = LEADING_IGNORE_CASE.test(pattern);
  const source = withJavaScriptGroupNames(pattern.replace(LEADING_IGNORE_CASE, ""));
  const flags = `g${ignoreCase || inlineIgnoreCase ? "i" : ""}`;
  return regExpOrNull(source, `${flags}u`) ?? regExpOrNull(source, flags);
}

const PCRE_NAMED_GROUP = "(?P<";

/** `pattern` with PCRE2's `(?P<name>` written as JavaScript's `(?<name>`: only where it opens a group,
 *  not after a backslash or inside a character class. */
function withJavaScriptGroupNames(pattern: string): string {
  const pieces: string[] = [];
  const state = { index: 0, inClass: false };
  while (state.index < pattern.length) {
    const char = pattern[state.index] ?? "";
    const opensNamedGroup = !state.inClass && pattern.startsWith(PCRE_NAMED_GROUP, state.index);
    const step = char === "\\" ? 2 : opensNamedGroup ? PCRE_NAMED_GROUP.length : 1;
    pieces.push(opensNamedGroup ? "(?<" : pattern.slice(state.index, state.index + step));
    if (char === "[" && !state.inClass) state.inClass = true;
    else if (char === "]" && state.inClass) state.inClass = false;
    state.index += step;
  }
  return pieces.join("");
}

function regExpOrNull(source: string, flags: string): RegExp | null {
  try {
    return new RegExp(source, flags);
  } catch {
    return null;
  }
}

const matchesOf = (text: string, pattern: RegExp): RegExpExecArray[] => [...text.matchAll(pattern)];

export const regexTest = (text: string, pattern: RegExp): boolean => matchesOf(text, pattern).length > 0;

/** REGEXEXTRACT: the first match, every match (a column), or the first match's groups (a row). No
 *  match, or groups asked of a pattern without any, is #N/A. */
export function regexExtract(text: string, pattern: RegExp, mode: number): FormulaValue {
  const matches = matchesOf(text, pattern);
  const [first] = matches;
  if (!first) return NA_ERROR;
  if (mode === ALL_MATCHES) return matches.map((match) => [match[0]]);
  if (mode !== FIRST_MATCH_GROUPS) return first[0];
  const groups = first.slice(1).map((group): CellValue => group ?? "");
  return groups.length > 0 ? [groups] : NA_ERROR;
}

/** Which matches an occurrence picks: 0 every one, n the nth, -n the nth from the end. */
function picksMatch(occurrence: number, count: number): (index: number) => boolean {
  if (occurrence === 0) return () => true;
  const picked = occurrence > 0 ? occurrence - 1 : count + occurrence;
  return (index) => index === picked;
}

/** REGEXREPLACE: the text with the picked matches replaced; `$1`, `${1}`, `${name}`, `$0` and `$$` in
 *  the replacement read the match. An occurrence past the matches leaves the text as it is. */
export function regexReplace(text: string, pattern: RegExp, replacement: string, occurrence: number): string {
  const matches = matchesOf(text, pattern);
  const picks = picksMatch(Math.trunc(occurrence), matches.length);
  const pieces: string[] = [];
  const end = matches.reduce((from, match, index) => {
    if (!picks(index)) return from;
    pieces.push(text.slice(from, match.index), expanded(replacement, match));
    return match.index + match[0].length;
  }, 0);
  pieces.push(text.slice(end));
  return pieces.join("");
}

const REPLACEMENT_TOKEN = /\$(?:\$|(\d+)|\{(\w+)\})/g;

/** `replacement` with each `$…` token read from `match`; a group that is not there writes nothing. */
function expanded(replacement: string, match: RegExpExecArray): string {
  return replacement.replace(REPLACEMENT_TOKEN, (token, number: string | undefined, name: string | undefined) => {
    if (token === "$$") return "$";
    const key = number ?? name ?? "";
    const group = /^\d+$/.test(key) ? match[Number(key)] : match.groups?.[key];
    return group ?? "";
  });
}

/** A case_sensitivity or return_mode read as one of the values it takes, or #VALUE! (a fraction too,
 *  as TEXTBEFORE's match_mode is read). */
export const modeOf = (value: number, modes: readonly number[]): number | SpreadsheetError => (modes.includes(value) ? value : VALUE_ERROR);
