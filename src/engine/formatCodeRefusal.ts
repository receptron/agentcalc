/**
 * Format codes Excel's TEXT refuses with #VALUE!, whatever the value: a bracket that is no colour,
 * condition, currency or elapsed unit (`[Rot]`, `[u]`, `[€EUR]`), two colours in one section, the
 * letter `n`, a `/` in a section that is neither a date nor a fraction, and a text section holding
 * a digit, a placeholder or a date part. Pure: the code in, a yes or no out.
 */

import { GENERAL_NAME, maskLiterals, plainCode, splitFormatSections, splitTextSection } from "./formatSections";
import { parseDatePattern } from "./textDateFormat";
import { readFractionLayout } from "./fractionLayout";

const ENGLISH_COLOURS = new Set(["black", "blue", "cyan", "green", "magenta", "red", "white", "yellow"]);
const PALETTE_COLOUR = /^(?:color|色)(\d+)$/i;
const PALETTE_SIZE = 56;
// ja-JP reads a bracket starting with one of its colour names as that colour; en-US refuses it. Kept.
const JAPANESE_COLOUR = /^[黒青水緑紫赤白黄]/u;
const CONDITION = /^(<=|>=|<>|<|>|=)\s*[+-]?(?:\d+\.?\d*|\.\d+)$/;
const ELAPSED = /^(?:h+|m+|s+)$/i;
const DOUBLE_BYTE_DIGITS = /^DBNum[1-4]$/i;
// Quoted text, an escaped character, and the character after `_` or `*`: none of it is code.
const NOT_CODE = /"[^"]*"?|\\.|[_*]./gu;
const BRACKET = /\[([^\]]*)\]/g;
const GENERAL_WORDS = new RegExp(GENERAL_NAME.source, "gi");
// A letter some locale reads as a date or era code, or the Chinese meridiem: a `/` beside one may be a date's.
const DATE_LETTER = /[abdeghmnrsy]|上午\/下午/i;
const TEXT_SECTION_CODE = /[0-9#?ymdhs]/i;
// General written in another language: ja-JP reads its `G` as the era and the rest as text, so it is
// refused only where that date reading fails (beside a digit placeholder: `G/표준0`).
const FOREIGN_GENERAL = /^\s*G\/(?!標準)/;
// A `:` right before a digit placeholder, outside a time code (`0:0`, `:0`).
const COLON_BEFORE_DIGIT = /:[0#?]/;

const bracketContents = (section: string): string[] => Array.from(section.replace(NOT_CODE, "").matchAll(BRACKET), (match) => match[1] ?? "");

function isPaletteColour(content: string): boolean {
  const index = Number(PALETTE_COLOUR.exec(content)?.[1]);
  return index >= 1 && index <= PALETTE_SIZE;
}

const isColour = (content: string): boolean => ENGLISH_COLOURS.has(content.toLowerCase()) || isPaletteColour(content) || JAPANESE_COLOUR.test(content);

const isAcceptedBracket = (content: string): boolean =>
  isColour(content) || content.startsWith("$") || CONDITION.test(content) || ELAPSED.test(content) || DOUBLE_BYTE_DIGITS.test(content);

function refusesBrackets(section: string): boolean {
  const contents = bracketContents(section);
  return !contents.every(isAcceptedBracket) || contents.filter(isColour).length > 1;
}

/** A section's code with its literals and brackets taken out. */
const bareCode = (section: string): string => maskLiterals(section).masked.replace(BRACKET, "");

/** A `/` or a `:` before a digit, with no letter a date could use; a `/` in a fraction is read. */
function refusesSeparator(code: string, masked: string): boolean {
  if (DATE_LETTER.test(code)) return false;
  return COLON_BEFORE_DIGIT.test(code) || (code.includes("/") && readFractionLayout(masked) === null);
}

const isUnreadForeignGeneral = (code: string, section: string): boolean => FOREIGN_GENERAL.test(code) && parseDatePattern(plainCode(section)) === null;

/** `n` anywhere outside `General`, a General in another language no date reading takes, or a misplaced separator. */
function refusesNumberSection(section: string): boolean {
  const code = bareCode(section);
  if (/n/i.test(code.replace(GENERAL_WORDS, "")) || isUnreadForeignGeneral(code, section)) return true;
  return refusesSeparator(code, maskLiterals(section).masked);
}

/** Whether TEXT answers #VALUE! for `format`, whatever the value. */
export function refusesFormatCode(format: string): boolean {
  const sections = splitFormatSections(format);
  const { numberSections, textSection } = splitTextSection(sections);
  if (sections.some(refusesBrackets) || numberSections.some(refusesNumberSection)) return true;
  return textSection !== undefined && TEXT_SECTION_CODE.test(bareCode(textSection));
}
