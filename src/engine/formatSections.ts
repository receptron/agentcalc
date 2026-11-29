/**
 * The two parts of an Excel number-format code that sit around its numeric core: the `;`
 * sections (positive;negative;zero;text) and the literal text (`"USD"`, `\x`).
 */

const MAX_SECTIONS = 4;
// Each literal stands in the code as one private-use character, so the numeric parser never
// reads a `0`, `#`, `%` or `,` written inside quotes as a placeholder, and the literal is put back after.
const LITERAL_MARK_BASE = 0xe000;
const LITERAL_MARK = /[\uE000-\uF8FF]/gu;
const LITERAL_MARK_CHAR = /^[\uE000-\uF8FF]$/u;

interface CodeToken {
  text: string;
  isLiteral: boolean;
  /** The token as written, quotes or backslash included. */
  source: string;
  end: number;
}

/** The token that starts at `start`: a quoted literal, an escaped character, or one code character. */
function tokenAt(code: string, start: number): CodeToken {
  const char = code[start] ?? "";
  if (char === "\\") return { text: code[start + 1] ?? "", isLiteral: true, source: code.slice(start, start + 2), end: start + 2 };
  // A mark character written in the code itself is literal too, or restoreLiterals would replace it.
  const isMarkChar = LITERAL_MARK_CHAR.test(char);
  if (char !== '"') return { text: char, isLiteral: isMarkChar, source: char, end: start + 1 };
  const close = code.indexOf('"', start + 1);
  const end = close === -1 ? code.length : close + 1;
  return { text: code.slice(start + 1, close === -1 ? code.length : close), isLiteral: true, source: code.slice(start, end), end };
}

function tokensOf(code: string): CodeToken[] {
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

/** The section Excel formats `value` with, and the value it formats there; null past four sections. */
export function chooseSection(value: number, sections: string[]): ChosenSection | null {
  if (sections.length > MAX_SECTIONS) return null;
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
