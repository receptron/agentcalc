/**
 * CELL("format"): the short code Excel answers for a cell's number format (`F2`, `,0`, `C2-`, `P0`,
 * `D4`), with whether negative numbers take a colour and whether positive ones take brackets. Microsoft
 * lists the code for each built-in format; a format it does not list gets the code of the listed one it
 * is written like. Pure.
 */

import { isGeneralName, plainCode, splitFormatSections } from "./formatSections";
import { parseDatePattern } from "./textDateFormat";
import type { DateToken } from "./dateToken";
import { isColourName } from "./formatColour";

const GENERAL_CODE = "G";
// What writes text and no digits: quoted text, an escaped character, the width of one (`_)`), a fill (`*-`).
const WRITTEN_TEXT = /"[^"]*"|\\.|_.|\*./gu;
const CURRENCY = /[$¥€£]|\[\$[^\]]*\]/;
const BRACKETS = /\[([^\]]*)\]/g;
const PLACEHOLDER = /[0#?]/;
const DECIMALS = /\.([0#?]+)/;
const SCIENTIFIC = /E[+-]/i;
const THOUSANDS = /[0#?],[0#?]/;
const FRACTION = /[0#?]\s*\/\s*[0-9#?]/;
const MONTH_NAME_WIDTH = 3;

/** A format section with its written text taken out, so a `0` or `(` inside quotes is not read. */
const digitsPart = (section: string): string => section.replace(WRITTEN_TEXT, "");

/** The letter for a number section, with its decimal places: F, `,`, C, P or S. */
function numberCode(section: string): string {
  const plain = digitsPart(section);
  const bare = plain.replace(BRACKETS, "");
  if (!PLACEHOLDER.test(bare) || FRACTION.test(bare)) return GENERAL_CODE;
  const decimals = DECIMALS.exec(bare)?.[1]?.length ?? 0;
  if (SCIENTIFIC.test(bare)) return `S${decimals}`;
  if (bare.includes("%")) return `P${decimals}`;
  if (CURRENCY.test(plain)) return `C${decimals}`;
  return THOUSANDS.test(bare) ? `,${decimals}` : `F${decimals}`;
}

const has = (tokens: readonly DateToken[], kind: string): boolean => tokens.some((token) => token.kind === kind);
const isMonthName = (token: DateToken): boolean => token.kind === "month" && token.width >= MONTH_NAME_WIDTH;

/** D6–D9 for a time alone: with or without seconds, with or without AM/PM. */
function timeCode(tokens: readonly DateToken[]): string {
  const seconds = has(tokens, "second");
  if (has(tokens, "meridiem")) return seconds ? "D6" : "D7";
  return seconds ? "D8" : "D9";
}

/** D1–D5 for a date: by whether it names the month and which of day and year it shows. */
function dateCode(tokens: readonly DateToken[]): string {
  const [day, year] = [has(tokens, "day"), has(tokens, "year") || has(tokens, "eraYear")];
  if (tokens.some(isMonthName)) {
    if (day) return year ? "D1" : "D2";
    return year ? "D3" : "D4";
  }
  return day && has(tokens, "month") && !year ? "D5" : "D4";
}

function sectionCode(section: string): string {
  const tokens = parseDatePattern(plainCode(section));
  if (tokens === null) return numberCode(section);
  const isDate = ["year", "month", "day", "era", "eraYear", "japaneseWeekday"].some((kind) => has(tokens, kind));
  return isDate ? dateCode(tokens) : timeCode(tokens);
}

/** The code CELL("format") answers for `format`, General when there is none. */
export function cellFormatCode(format: string | undefined): string {
  const positive = (splitFormatSections(format ?? "")[0] ?? "").trim();
  const code = positive === "" || isGeneralName(positive) ? GENERAL_CODE : sectionCode(positive);
  return `${code}${negativeInColour(format) ? "-" : ""}${positiveInBrackets(format) ? "()" : ""}`;
}

/** CELL("color"): whether negative numbers are shown in a colour. */
export const negativeInColour = (format: string | undefined): boolean =>
  Array.from(digitsPart(splitFormatSections(format ?? "")[1] ?? "").matchAll(BRACKETS), (match) => match[1] ?? "").some(isColourName);

/** CELL("parentheses"): whether positive numbers, or all of them, are shown in brackets. */
export const positiveInBrackets = (format: string | undefined): boolean => digitsPart(splitFormatSections(format ?? "")[0] ?? "").includes("(");
