/**
 * The rules of REGEXTEST, REGEXEXTRACT and REGEXREPLACE. Excel reads PCRE2 patterns; these run on
 * JavaScript's RegExp in Unicode mode, with PCRE2's leading `(?i)`, `(?P<name>…)`, `\A`, `\z`, `\Z`,
 * `\x{…}` and escaped symbols written into it. What JavaScript does not know (possessive quantifiers,
 * atomic groups) is an invalid pattern, #VALUE!.
 */

import { NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { parseReplacement } from "./regexReplacement";
import { expandReplacement } from "./regexReplacementExpansion";
import { backtracksWithoutEnd } from "./regexRunaway";

/** case_sensitivity and return_mode, as Excel numbers them. */
export const CASE_SENSITIVE = 0;
export const CASE_INSENSITIVE = 1;
export const FIRST_MATCH = 0;
export const ALL_MATCHES = 1;
export const FIRST_MATCH_GROUPS = 2;

const LEADING_IGNORE_CASE = /^\(\?i\)/;

/** `pattern` as a RegExp that finds every match, or null when it is not a pattern. Unicode mode, so
 *  `.` takes a whole character and an escape JavaScript does not know is refused, not read literally.
 *  A pattern that can backtrack without end is refused too: nothing could stop it once it runs. */
export function compiledPattern(pattern: string, ignoreCase: boolean): RegExp | null {
  const inlineIgnoreCase = LEADING_IGNORE_CASE.test(pattern);
  const source = withJavaScriptSyntax(pattern.replace(LEADING_IGNORE_CASE, ""));
  const flags = `gu${ignoreCase || inlineIgnoreCase ? "i" : ""}`;
  try {
    const compiled = new RegExp(source, flags);
    return backtracksWithoutEnd(source, flags) ? null : compiled;
  } catch {
    return null;
  }
}

const PCRE_NAMED_GROUP = "(?P<";
const HEX = 16;
// PCRE2 anchors JavaScript writes another way: \A the start, \z the end, \Z the end or before a final newline.
const ANCHORS: Record<string, string> = { A: "^", z: "$", Z: "(?=\\n?$)" };

/** What the escape `\` + `char` is in JavaScript: a PCRE2 anchor outside a class, `\x{…}` as `\u{…}`,
 *  and an escaped symbol as its code point (PCRE2 reads `\-` or `\"` anywhere; Unicode mode does not). */
function escapeFor(char: string, inClass: boolean, next: string): string {
  const anchor = inClass ? undefined : ANCHORS[char];
  if (anchor !== undefined) return anchor;
  if (char === "x") return next === "{" ? "\\u" : "\\x";
  if (/[\p{L}\p{N}]/u.test(char)) return `\\${char}`;
  return `\\u{${(char.codePointAt(0) ?? 0).toString(HEX)}}`;
}

/** `pattern` written in JavaScript's syntax: escapes through `escapeFor`, and PCRE2's `(?P<name>` as
 *  `(?<name>` where it opens a group, not inside a character class. */
function withJavaScriptSyntax(pattern: string): string {
  const pieces: string[] = [];
  const state = { index: 0, inClass: false };
  while (state.index < pattern.length) {
    const char = pattern[state.index] ?? "";
    const following = pattern.codePointAt(state.index + 1);
    const escaped = char === "\\" && following !== undefined ? String.fromCodePoint(following) : "";
    const opensNamedGroup = !state.inClass && pattern.startsWith(PCRE_NAMED_GROUP, state.index);
    const opening = !escaped && !state.inClass && char === "[" ? classOpening(pattern, state.index) : null;
    if (escaped) pieces.push(escapeFor(escaped, state.inClass, pattern[state.index + 2] ?? ""));
    else pieces.push(opening?.text ?? (opensNamedGroup ? "(?<" : char));
    if (opening) state.inClass = true;
    else if (char === "]" && state.inClass) state.inClass = false;
    state.index += opening?.length ?? consumedLength(escaped, opensNamedGroup);
  }
  return pieces.join("");
}

/** How many characters of the pattern a piece that opens no class consumed. */
const consumedLength = (escaped: string, opensNamedGroup: boolean): number => (escaped ? 1 + escaped.length : opensNamedGroup ? PCRE_NAMED_GROUP.length : 1);

/** A character class's opening at `index`: `[`, a `^`, and a `]` written first, which PCRE2 reads as the
 *  character itself (`[]a]`, `[^]]`) and JavaScript as the class's end. */
function classOpening(pattern: string, index: number): { text: string; length: number } {
  const negated = pattern[index + 1] === "^";
  const bracketFirst = pattern[index + (negated ? 2 : 1)] === "]";
  const text = `[${negated ? "^" : ""}${bracketFirst ? "\\]" : ""}`;
  return { text, length: 1 + (negated ? 1 : 0) + (bracketFirst ? 1 : 0) };
}

const matchesOf = (text: string, pattern: RegExp): RegExpExecArray[] => [...text.matchAll(pattern)];

export const regexTest = (text: string, pattern: RegExp): boolean => matchesOf(text, pattern).length > 0;

/** REGEXEXTRACT: the first match, every match (a row, as Excel answers it), or the first match's groups (a row). No
 *  match, or groups asked of a pattern without any, is #N/A. */
export function regexExtract(text: string, pattern: RegExp, mode: number): FormulaValue {
  const matches = matchesOf(text, pattern);
  const [first] = matches;
  if (!first) return NA_ERROR;
  if (mode === ALL_MATCHES) return [matches.map((match) => match[0])];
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

/** REGEXREPLACE: the text with the picked matches replaced, the replacement read as `regexReplacement.ts`
 *  describes. A token that is not one, or a group the pattern does not have, is #VALUE! once a match is
 *  replaced; an occurrence past the matches leaves the text as it is. */
export function regexReplace(text: string, pattern: RegExp, replacement: string, occurrence: number): string | SpreadsheetError {
  const tokens = parseReplacement(replacement);
  const matches = matchesOf(text, pattern);
  const picks = picksMatch(Math.trunc(occurrence), matches.length);
  const pieces: string[] = [];
  const state = { from: 0, failed: false };
  matches.forEach((match, index) => {
    if (state.failed || !picks(index)) return;
    const written = expandReplacement(tokens, { subject: text, match });
    if (written === null) state.failed = true;
    pieces.push(text.slice(state.from, match.index), written ?? "");
    state.from = match.index + match[0].length;
  });
  pieces.push(text.slice(state.from));
  return state.failed ? VALUE_ERROR : pieces.join("");
}

/** A case_sensitivity or return_mode read as one of the values it takes, or #VALUE! (a fraction too,
 *  as TEXTBEFORE's match_mode is read). */
export const modeOf = (value: number, modes: readonly number[]): number | SpreadsheetError => (modes.includes(value) ? value : VALUE_ERROR);
