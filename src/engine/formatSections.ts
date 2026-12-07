/**
 * The two parts of an Excel number-format code that sit around its numeric core: the `;`
 * sections (positive;negative;zero;text) and the literal text (`"USD"`, `\x`, and what `_x`,
 * `[Red]` and `[$€-407]` write into TEXT's answer).
 */

import { isColourName } from "./formatColour";
import { halfWidthFormatCode } from "./formatCodeWidth";

const MAX_SECTIONS = 4;
// `[DBNum1]`–`[DBNum4]` choose the numerals a section writes (doubleByteNumerals.ts) and write nothing themselves.
const DOUBLE_BYTE_NUMERALS = /^DBNum[1-4]$/i;
export const GENERAL = "General";
// General's names: `General`, and ja-JP's `G/標準`, which reads as General with or without a `[DBNum]`.
export const GENERAL_NAME = /General|G\/標準/i;
const WHOLE_GENERAL_NAME = new RegExp(`^(?:${GENERAL_NAME.source})$`, "i");

/** Whether `code` is a General name and nothing else. */
export const isGeneralName = (code: string): boolean => WHOLE_GENERAL_NAME.test(halfWidthFormatCode(code));
// A condition, `[>=1000]`: it chooses a section and writes nothing (see chooseSection).
const CONDITION = /^(<=|>=|<>|<|>|=)\s*([+-]?(?:\d+\.?\d*|\.\d+))$/;
const CONDITIONED_SECTIONS = 2;
const DEFAULT_AFTER_CONDITIONS = 2;
// Each literal stands in the code as one private-use character, so the numeric parser never
// reads a `0`, `#`, `%` or `,` written inside quotes as a placeholder, and the literal is put back after.
const LITERAL_MARK_BASE = 0xe000;
const LITERAL_MARK = /[\uE000-\uF8FF]/gu;
const LITERAL_MARK_CHAR = /^[\uE000-\uF8FF]$/u;

export interface CodeToken {
  text: string;
  isLiteral: boolean;
  /** The token as written, quotes or backslash included. */
  source: string;
  end: number;
}

const FILL_MARK = "*";
const SKIP_MARK = "_";

/** The whole code point after the fill mark at `start`, so a wide fill outside the BMP (`*𠀋`) is one
 *  character; "" at the end of the code. */
const fillCharacter = (code: string, start: number): string => {
  const codePoint = code.codePointAt(start + 1);
  return codePoint === undefined ? "" : String.fromCodePoint(codePoint);
};

/** `\x`, `*x` or `_x` at `start`: the mark and `after`, the character after it. */
function markedToken(code: string, start: number, after: string, text: string): CodeToken {
  const end = start + 1 + after.length;
  return { text, isLiteral: true, source: code.slice(start, end), end };
}

/** What a bracket holding `content` writes: nothing for a colour (TEXT's answer carries none) or a `[DBNum]`, `sym` for `[$sym-locale]`
 *  (`[$-409]` names a locale only; a quoted `"$"` is the symbol without its quotes); null for any
 *  other bracket (a condition, elapsed time). */
function bracketText(content: string): string | null {
  if (CONDITION.test(content)) return "";
  if (content.startsWith("$")) return (content.slice(1).split("-")[0] ?? "").replaceAll('"', "");
  return isColourName(content) || DOUBLE_BYTE_NUMERALS.test(content) ? "" : null;
}

/** The `[...]` that opens at `start` as a literal token, or null when it is not one. */
function bracketToken(code: string, start: number): CodeToken | null {
  const close = code.indexOf("]", start);
  const text = close === -1 ? null : bracketText(code.slice(start + 1, close));
  return text === null ? null : { text, isLiteral: true, source: code.slice(start, close + 1), end: close + 1 };
}

/** The token that starts at `start`: a quoted literal, an escaped character, `_x` (a space as
 *  wide as x, which TEXT writes as one space), `*x` (x repeated to fill the column, which the cell
 *  display, drawing no fill, writes once; TEXT drops it, textFill.ts), a colour or currency bracket, or one code character. */
function tokenAt(code: string, start: number): CodeToken {
  const char = code[start] ?? "";
  // A `*` with no character before its section ends fills with nothing, and leaves the `;` to split.
  if (char === FILL_MARK && code[start + 1] === ";") return { text: "", isLiteral: true, source: char, end: start + 1 };
  const unit = code[start + 1] ?? "";
  if (char === "\\") return markedToken(code, start, unit, unit);
  if (char === FILL_MARK) return markedToken(code, start, fillCharacter(code, start), fillCharacter(code, start));
  if (char === SKIP_MARK) return markedToken(code, start, unit, " ");
  const bracket = char === "[" ? bracketToken(code, start) : null;
  if (bracket) return bracket;
  // A mark character written in the code itself is literal too, or restoreLiterals would replace it.
  const isMarkChar = LITERAL_MARK_CHAR.test(char);
  if (char !== '"') return { text: char, isLiteral: isMarkChar, source: char, end: start + 1 };
  const close = code.indexOf('"', start + 1);
  const end = close === -1 ? code.length : close + 1;
  return { text: code.slice(start + 1, close === -1 ? code.length : close), isLiteral: true, source: code.slice(start, end), end };
}

/** Whether `token` is a fill `*x`, the mark included. */
export const isFillToken = (token: CodeToken): boolean => token.isLiteral && token.source.startsWith(FILL_MARK);

/** The tokens of a format code, in order (see tokenAt), its full-width code characters read in half
 *  width (formatCodeWidth.ts). */
export function tokensOf(written: string): CodeToken[] {
  const code = halfWidthFormatCode(written);
  const tokens: CodeToken[] = [];
  const cursor = { at: 0 };
  while (cursor.at < code.length) {
    const token = tokenAt(code, cursor.at);
    tokens.push(token);
    cursor.at = token.end;
  }
  return tokens;
}

/** The `;`-separated sections of a format code; a `;` inside quotes or escaped is literal. */
export function splitFormatSections(code: string): string[] {
  const sections: string[][] = [[]];
  tokensOf(code).forEach((token) => {
    if (!token.isLiteral && token.text === ";") sections.push([]);
    else sections.at(-1)?.push(token.source);
  });
  return sections.map((pieces) => pieces.join(""));
}

export interface ChosenSection {
  code: string;
  value: number;
  /** Whether the section prints the minus itself; a negative section writes its own sign, if any. */
  showsSign: boolean;
}

const hasTextPlaceholder = (section: string): boolean => tokensOf(section).some((token) => !token.isLiteral && token.text === "@");

export interface SplitSections {
  /** The sections a number is formatted with: positive, negative and zero. */
  numberSections: string[];
  /** The section text is written through, its `@` standing for the text. */
  textSection: string | undefined;
}

/** The text section is the fourth, or the last of fewer when it holds an `@` (`yyyy-mm-dd;@`,
 *  the code Excel writes for its own date formats). A code that is only a text section leaves a
 *  number to General. Past four sections nothing is split off, so chooseSection declines it. */
export function splitTextSection(sections: string[]): SplitSections {
  const last = sections.at(-1) ?? "";
  const isText = sections.length === MAX_SECTIONS || (sections.length < MAX_SECTIONS && hasTextPlaceholder(last));
  if (!isText) return { numberSections: sections, textSection: undefined };
  const numberSections = sections.slice(0, -1);
  return { numberSections: numberSections.length > 0 ? numberSections : [GENERAL], textSection: last };
}

/** `text` written through a text section: each `@` is the text, each literal its own text. */
export function renderTextSection(section: string, text: string): string {
  return tokensOf(section)
    .map((token) => (!token.isLiteral && token.text === "@" ? text : token.text))
    .join("");
}

const quotedLiteral = (text: string): string =>
  text
    .split('"')
    .map((piece) => `"${piece}"`)
    .join('\\"');

/** `code` with every literal written as a quoted one, so a reader that knows only `"…"` and `\x`
 *  (the date-code reader) sees `_x`, colours and currency brackets as the text they write. */
export function plainCode(code: string): string {
  return tokensOf(code)
    .map((token) => (token.isLiteral ? quotedLiteral(token.text) : token.text))
    .join("");
}

/** `code` without the brackets that write nothing (a colour, a locale-only `[$-409]`), every other
 *  token as written. */
export function withoutSilentBrackets(code: string): string {
  return tokensOf(code)
    .filter((token) => !(token.isLiteral && token.text === "" && token.source.startsWith("[")))
    .map((token) => token.source)
    .join("");
}

type Condition = (value: number) => boolean;

const COMPARISONS: Record<string, (value: number, bound: number) => boolean> = {
  "<": (value, bound) => value < bound,
  "<=": (value, bound) => value <= bound,
  ">": (value, bound) => value > bound,
  ">=": (value, bound) => value >= bound,
  "=": (value, bound) => value === bound,
  "<>": (value, bound) => value !== bound,
};

/** The condition a section is written with (`[>=1000]0.0,"K"`), or undefined. */
export function sectionCondition(section: string): Condition | undefined {
  const content = tokensOf(section)
    .filter((token) => token.isLiteral && token.source.startsWith("["))
    .map((token) => token.source.slice(1, -1))
    .find((inner) => CONDITION.test(inner));
  const [, operator = "", bound = ""] = content === undefined ? [] : (CONDITION.exec(content) ?? []);
  const compare = COMPARISONS[operator];
  return compare === undefined ? undefined : (value) => compare(value, Number(bound));
}

/** Whether the section at `index` takes the numbers no condition took. Of two sections, the second
 *  does; of three or more, the second keeps its default condition (below 0), so the third does. */
const takesTheRest = (index: number, sections: string[], conditions: (Condition | undefined)[]): boolean =>
  index >= DEFAULT_AFTER_CONDITIONS || (conditions[index] === undefined && !(index === 1 && sections.length > DEFAULT_AFTER_CONDITIONS));

/** Whether `code` writes literal text only, no number (`"n"`). */
const writesOnlyLiterals = (code: string): boolean => isOnlyLiterals(maskLiterals(code).masked);

/** The section conditions choose: the first of the first two whose condition holds, else the one
 *  that takes the rest (`takesTheRest`). Null when no section is left, and for a negative number
 *  whose section writes a number: Microsoft does not document its minus sign under conditions. */
function chooseByCondition(value: number, sections: string[], conditions: (Condition | undefined)[]): ChosenSection | null {
  const held = conditions.findIndex((condition) => condition?.(value) === true);
  const rest = sections.findIndex((_, index) => takesTheRest(index, sections, conditions));
  const index = held !== -1 ? held : rest;
  const code = sections[index];
  if (code === undefined || (value < 0 && !writesOnlyLiterals(code))) return null;
  return { code, value, showsSign: true };
}

/** The section Excel formats `value` with, and the value it formats there; null past four sections. */
export function chooseSection(value: number, sections: string[]): ChosenSection | null {
  if (sections.length > MAX_SECTIONS) return null;
  const conditions = sections.slice(0, CONDITIONED_SECTIONS).map(sectionCondition);
  if (conditions.some((condition) => condition !== undefined)) return chooseByCondition(value, sections, conditions);
  const [positive = "", negative, zero] = sections;
  if (value < 0 && negative !== undefined) return { code: negative, value: -value, showsSign: false };
  if (value === 0 && zero !== undefined) return { code: zero, value, showsSign: false };
  return { code: positive, value, showsSign: true };
}

export interface MaskedCode {
  /** The code with each literal replaced by one mark character. */
  masked: string;
  literals: string[];
}

/** `code` with its literals taken out (see LITERAL_MARK_BASE). */
export function maskLiterals(code: string): MaskedCode {
  const literals: string[] = [];
  const pieces = tokensOf(code).map((token) => {
    if (!token.isLiteral) return token.text;
    literals.push(token.text);
    return String.fromCodePoint(LITERAL_MARK_BASE + literals.length - 1);
  });
  return { masked: pieces.join(""), literals };
}

/** `text` with each mark put back as the literal it stands for. */
export const restoreLiterals = (text: string, literals: string[]): string =>
  text.replace(LITERAL_MARK, (mark) => literals[(mark.codePointAt(0) ?? LITERAL_MARK_BASE) - LITERAL_MARK_BASE] ?? "");

/** Whether a masked code is literal text only (spaces aside), which a section may be: `0;"none"`. */
export const isOnlyLiterals = (masked: string): boolean => masked.trim() !== "" && masked.replace(LITERAL_MARK, "").trim() === "";
