/**
 * What deciding to set aside an argument read only when needed reads of the call holding it, and the placeholders
 * standing for set-aside arguments while the passes run. Pure.
 */

import { codeUnits } from "./codeUnits";
import { endOfStringLiteral } from "./expressionText";
import { readsOnlyWhenNeeded } from "./pieceByPieceCalls";

/** Whether every argument a call `name` reads other than those it reads only when needed answers alike each time
 *  (`answersAlike`), so deciding the call ahead reads what its own evaluation would. */
export const readsAlikeAhead = (name: string, args: readonly string[], answersAlike: (text: string) => boolean): boolean =>
  args.every((arg, at) => readsOnlyWhenNeeded(name, at) || answersAlike(arg));

/** Where in literal-blanked text the argument at `index` of the call whose brackets open at `open` and close at `close`
 *  starts and ends; null when the call has fewer arguments. Brackets and braces nest; a comma inside them is not the
 *  call's. */
export function argumentSpan(blanked: string, open: number, close: number, index: number): { readonly start: number; readonly end: number } | null {
  const commas: number[] = [];
  const depth = { now: 0 };
  codeUnits(blanked.slice(open + 1, close)).forEach((char, at) => {
    if (char === "(" || char === "{" || char === "[") depth.now += 1;
    else if (char === ")" || char === "}" || char === "]") depth.now -= 1;
    else if (char === "," && depth.now === 0) commas.push(open + 1 + at);
  });
  const bounds = [open, ...commas, close];
  const [before, after] = [bounds[index], bounds[index + 1]];
  return before === undefined || after === undefined ? null : { start: before + 1, end: after };
}

/** A span of a formula and the text written in its place. */
export interface SetAsideArgument {
  readonly start: number;
  readonly end: number;
  readonly resolved: string;
}

// Starts a placeholder's text; a placeholder is a whole double-quoted literal, so text elsewhere is never read as one.
const PLACEHOLDER_START = "\u0000";
const DIGITS = /^\d+$/u;

/** The tag and number a placeholder's text spells, if it spells one. */
function placeholderParts(text: string): { readonly tag: string; readonly at: string } | undefined {
  const [tag = "", at = "", ...rest] = text.slice(PLACEHOLDER_START.length).split(".");
  return text.startsWith(PLACEHOLDER_START) && rest.length === 0 && DIGITS.test(tag) && DIGITS.test(at) ? { tag, at } : undefined;
}
const DOUBLE_QUOTE = '"';
const SINGLE_QUOTE = "'";

/** Where each double-quoted literal of `text` starts and ends, as the engine reads literals: a single-quoted name
 *  (a sheet's) is one piece, so a double quote inside it starts none. */
export function doubleQuotedLiterals(text: string): { readonly start: number; readonly end: number }[] {
  const literals: { start: number; end: number }[] = [];
  const cursor = { at: 0 };
  while (cursor.at < text.length) {
    const char = text[cursor.at];
    const end = char === DOUBLE_QUOTE || char === SINGLE_QUOTE ? endOfStringLiteral(text, cursor.at) : cursor.at + 1;
    if (char === DOUBLE_QUOTE) literals.push({ start: cursor.at, end });
    cursor.at = end;
  }
  return literals;
}

/** The text of a double-quoted literal spanning `start` to `end`, quotes taken off. */
const literalText = (text: string, start: number, end: number): string => text.slice(start + 1, end - 1);

/** The smallest tag no literal of `formula` spells as a placeholder's, so placeholders tagged with it match none of the
 *  formula's own strings. */
export function placeholderTag(formula: string): string {
  const used = new Set(doubleQuotedLiterals(formula).flatMap(({ start, end }) => placeholderParts(literalText(formula, start, end))?.tag ?? []));
  const tag = Array.from({ length: used.size + 1 }, (_, at) => String(at)).find((candidate) => !used.has(candidate));
  return tag ?? String(used.size);
}

const placeholder = (tag: string, at: number): string => `"${PLACEHOLDER_START}${tag}.${at}"`;

/** `formula` with each set-aside span (disjoint, in order) written as a placeholder literal tagged `tag`. */
export function withPlaceholders(formula: string, setAside: readonly SetAsideArgument[], tag: string): string {
  const parts: string[] = [];
  const rest = setAside.reduce((from, { start, end }, at) => {
    parts.push(formula.slice(from, start), placeholder(tag, at));
    return end;
  }, 0);
  parts.push(formula.slice(rest));
  return parts.join("");
}

/** The argument a whole literal tagged `tag` stands for, if it is such a placeholder. */
function setAsideFor(literal: string, setAside: readonly SetAsideArgument[], tag: string): string | undefined {
  const parts = placeholderParts(literal);
  return parts?.tag === tag ? setAside[Number(parts.at)]?.resolved : undefined;
}

/** `text` with every whole literal that is a placeholder tagged `tag` written back, in one pass, as the argument it
 *  stands for; text inside other literals and sheet names is left alone. */
export function withPlaceholdersRestored(text: string, setAside: readonly SetAsideArgument[], tag: string): string {
  if (setAside.length === 0) return text;
  const parts: string[] = [];
  const rest = doubleQuotedLiterals(text).reduce((from, { start, end }) => {
    const restored = setAsideFor(literalText(text, start, end), setAside, tag);
    if (restored === undefined) return from;
    parts.push(text.slice(from, start), restored);
    return end;
  }, 0);
  parts.push(text.slice(rest));
  return parts.join("");
}

const OPENING_OF = new Map([
  [")", "("],
  ["]", "["],
  ["}", "{"],
]);

/** Whether every bracket of literal-blanked text closes one of its own kind, so spans found by brackets nest. */
export function bracketsPair(blanked: string): boolean {
  const open: string[] = [];
  return (
    codeUnits(blanked).every((char) => {
      if (char === "(" || char === "[" || char === "{") open.push(char);
      const opening = OPENING_OF.get(char);
      return opening === undefined || open.pop() === opening;
    }) && open.length === 0
  );
}
