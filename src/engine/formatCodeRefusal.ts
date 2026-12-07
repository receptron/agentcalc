/**
 * Format codes Excel's TEXT refuses with #VALUE!, whatever the value: a bracket that is no colour,
 * condition, currency or elapsed unit (`[Rot]`, `[u]`, `[€EUR]`), two colours in one section, the
 * letter `n`, a `/` in a section that is neither a date nor a fraction, more than 127 decimals, a
 * section ending in `!` (ja-JP's escape, with nothing to escape), a malformed locale tag or two in one
 * section (localeTagSpelling.ts), and a text section holding a digit, a placeholder or a date part. Pure: the code in, a yes or no out.
 */

import { GENERAL_NAME, maskLiterals, plainCode, splitFormatSections, splitTextSection, tokensOf } from "./formatSections";
import { exceedsDecimals, readNumberLayout } from "./numberLayout";
import { parseDatePattern } from "./textDateFormat";
import { readFractionLayout } from "./fractionLayout";
import { isColourName } from "./formatColour";
import { holdsLocaleTag, isWellFormedCurrencyBracket } from "./localeTagSpelling";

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
// ja-JP reads `!` as an escape, so one that ends a section escapes nothing (`0;0;0;@!`). Mac en-US writes it.
const ESCAPE_MARK = "!";

const bracketContents = (section: string): string[] => Array.from(section.replace(NOT_CODE, "").matchAll(BRACKET), (match) => match[1] ?? "");

const isAcceptedBracket = (content: string): boolean =>
  isColourName(content) ||
  (content.startsWith("$") && isWellFormedCurrencyBracket(content)) ||
  CONDITION.test(content) ||
  ELAPSED.test(content) ||
  DOUBLE_BYTE_DIGITS.test(content);

function refusesBrackets(section: string): boolean {
  const contents = bracketContents(section);
  return !contents.every(isAcceptedBracket) || contents.filter(isColourName).length > 1 || contents.filter(holdsLocaleTag).length > 1;
}

/** A section's code with its literals and brackets taken out. */
const bareCode = (section: string): string => maskLiterals(section).masked.replace(BRACKET, "");

/** A `/` or a `:` before a digit, with no letter a date could use; a `/` in a fraction is read. */
function refusesSeparator(code: string, masked: string): boolean {
  if (DATE_LETTER.test(code)) return false;
  return COLON_BEFORE_DIGIT.test(code) || (code.includes("/") && readFractionLayout(masked) === null);
}

const isUnreadForeignGeneral = (code: string, section: string): boolean => FOREIGN_GENERAL.test(code) && parseDatePattern(plainCode(section)) === null;

/** Whether a section's digit placeholders hold more decimals than Excel writes. */
function hasTooManyDecimals(masked: string): boolean {
  const layout = readNumberLayout(masked);
  return layout !== null && exceedsDecimals(layout);
}

/** `n` anywhere outside `General`, a General in another language no date reading takes, a misplaced
 *  separator, or too many decimals. */
function refusesNumberSection(section: string): boolean {
  const code = bareCode(section);
  if (/n/i.test(code.replace(GENERAL_WORDS, "")) || isUnreadForeignGeneral(code, section)) return true;
  const { masked } = maskLiterals(section);
  return refusesSeparator(code, masked) || hasTooManyDecimals(masked);
}

/** Whether `section` ends in an escape mark that is neither quoted nor escaped itself. */
function endsInEscapeMark(section: string): boolean {
  const last = tokensOf(section).at(-1);
  return last !== undefined && !last.isLiteral && last.text === ESCAPE_MARK;
}

/** Whether TEXT answers #VALUE! for `format`, whatever the value. */
export function refusesFormatCode(format: string): boolean {
  const sections = splitFormatSections(format);
  const { numberSections, textSection } = splitTextSection(sections);
  if (sections.some(refusesBrackets) || sections.some(endsInEscapeMark) || numberSections.some(refusesNumberSection)) return true;
  return textSection !== undefined && TEXT_SECTION_CODE.test(bareCode(textSection));
}
