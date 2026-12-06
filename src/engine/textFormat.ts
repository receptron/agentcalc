/**
 * Excel number-format patterns for the TEXT function.
 *
 * Deliberately separate from `formatter.formatNumber`, which renders CELL
 * display values: the two disagree on defaults — Excel's `TEXT(0.5,"0%")` is
 * `"50%"`, while a cell carrying the format `0%` has always displayed
 * `"50.00%"` — so sharing the whole path would move every formatted cell in
 * every stored workbook. The display reads a code through here only when it has
 * sections, colours or literal text, which its own reading never handled.
 */

import {
  chooseSection,
  GENERAL,
  type ChosenSection,
  isOnlyLiterals,
  maskLiterals,
  restoreLiterals,
  splitFormatSections,
  splitTextSection,
} from "./formatSections";
import { type NumberLayout, readNumberLayout, writeNumberLayout, writesDigitlessExponent } from "./numberLayout";
import { formatReadValue, writesNoDigits } from "./subnormalText";
import { generalDisplayText } from "./generalDisplayText";
import { readFractionLayout, writeFraction } from "./fractionLayout";
import { textLetterRun } from "./formatCodeLetters";
import { inNumerals, numeralDigits } from "./numeralSystems";
import { digitByDigit, doubleByteSystemOf, generalDigits, generalNumerals, type DoubleByteSystem } from "./doubleByteNumerals";

const GENERAL_WORD = new RegExp(GENERAL, "i");
// ja-JP's General. Without a `[DBNum]` it keeps the engine's own fallback (the number as it stands).
const DOUBLE_BYTE_GENERAL_WORD = new RegExp(`${GENERAL}|G/標準`, "i");
const NONZERO_DIGIT = /[1-9]/;
// What a section without placeholders may hold besides letters to be text: a placeholder, `@`, a
// fraction's `/`, the scaling `%` `,` `.`, a bracket left unread, or a code letter makes it something else.
const CODE_CHARACTER = /[0#?@/%,.[\]\p{L}]/u;

/** Whether a masked section is text holding letters that are no code (`x`, `TTTT`, `Основной`), and no code. */
const isTextLetters = (masked: string): boolean => {
  const characters = Array.from(masked);
  const isText = characters.every((char, index) => textLetterRun(masked, index) > 0 || !CODE_CHARACTER.test(char));
  return isText && characters.some((_, index) => textLetterRun(masked, index) > 0);
};

interface WrittenNumber {
  text: string | null;
  /** Whether a negative number shows its sign though no digit written is above 0: a number with no
   *  digits (subnormalText.ts) in exponent form or as a fraction (`-0.00E-01`, `-0    `). */
  signsZeroDigits: boolean;
}

/** The digit layout of a masked section for `magnitude`. Exponent form with no digits places none, so
 *  any mantissa is read for it, where one the reader declines (`000.0E+00`) stays declined otherwise. */
const numberLayoutFor = (masked: string, magnitude: number): NumberLayout | null => {
  const anyMantissa = readNumberLayout(masked, true);
  return anyMantissa !== null && writesDigitlessExponent(anyMantissa, magnitude) ? anyMantissa : readNumberLayout(masked);
};

/** A masked number section written for `magnitude`: digit placeholders, else a fraction; null when
 *  it is neither. */
const writtenNumber = (masked: string, magnitude: number): WrittenNumber | null => {
  const layout = numberLayoutFor(masked, magnitude);
  if (layout) return { text: writeNumberLayout(layout, magnitude), signsZeroDigits: writesDigitlessExponent(layout, magnitude) };
  const fraction = readFractionLayout(masked);
  return fraction ? { text: writeFraction(fraction, magnitude), signsZeroDigits: writesNoDigits(magnitude) } : null;
};

/** The magnitude as General writes it: under a `[DBNum]`, every digit with place units (doubleByteNumerals.ts). */
const generalText = (magnitude: number, system: DoubleByteSystem | null): string => {
  const digits = system === null ? null : generalDigits(magnitude);
  const written = system !== null && digits !== null ? generalNumerals(digits, system) : null;
  return written ?? generalDisplayText(magnitude);
};

/** The General word a section holds (`G/標準` counts only under a `[DBNum]`), or null. */
const generalWordOf = (masked: string, section: ChosenSection): RegExp | null => {
  const word = doubleByteSystemOf(section.code) === null ? GENERAL_WORD : DOUBLE_BYTE_GENERAL_WORD;
  return word.test(masked) ? word : null;
};

/** A section holding `General`: the number as the General display writes it, in the section's text;
 *  a number with no digits (subnormalText.ts) as 0, without a sign. */
const generalSection = (masked: string, section: ChosenSection, word: RegExp): string => {
  const magnitude = writesNoDigits(Math.abs(section.value)) ? 0 : Math.abs(section.value);
  const sign = section.showsSign && section.value < 0 && magnitude !== 0 ? "-" : "";
  return masked.replace(word, `${sign}${generalText(magnitude, doubleByteSystemOf(section.code))}`);
};

/** The minus a section's written number takes. It follows the ROUNDED digits: -0.001 under "0.00"
 *  reads "0.00", not "-0.00". It stands in front of everything the section writes, currency included (-$1,234.50). */
const numberSign = (section: ChosenSection, text: string, signsZeroDigits: boolean): string =>
  section.showsSign && section.value < 0 && (NONZERO_DIGIT.test(text) || signsZeroDigits) ? "-" : "";

/** Written digits in the section's `[DBNum]`, else in the locale code's numerals. The `[DBNum]` wins,
 *  as it does in a date section, which writes no locale numerals. */
const inSectionNumerals = (written: string, firstSection: string, section: string): string => {
  const system = doubleByteSystemOf(section);
  return system === null ? inNumerals(written, numeralDigits(firstSection)) : digitByDigit(written, system);
};

/**
 * Render a number the way Excel's TEXT does: the digit placeholders and what
 * stands around them (numberLayout.ts), literal text such as `$`, `"USD"` or `_)`,
 * `General`, and the positive;negative;zero sections (a text section is skipped).
 *
 * Returns `null` for a format code it does not render, so the caller can keep
 * its own fallback rather than inventing a plausible wrong string.
 */
export const formatWithPattern = (value: number, pattern: string): string | null => {
  if (!Number.isFinite(value)) return null;
  const allSections = splitFormatSections(pattern);
  const { numberSections: sections } = splitTextSection(allSections);
  const section = chooseSection(formatReadValue(value), sections);
  if (!section) return null;
  // An empty section shows nothing: "0;" hides a negative, "0;0;" a zero.
  if (section.code === "" && sections.length > 1) return "";
  const { masked, literals } = maskLiterals(section.code);
  if (isOnlyLiterals(masked)) return restoreLiterals(masked, literals);
  // Letters that are no code: a number the section shows with its sign gets the minus (`TEXT(-5,"x")` is `-x`).
  if (isTextLetters(masked)) return restoreLiterals(`${section.showsSign && section.value < 0 ? "-" : ""}${masked}`, literals);
  const generalWord = generalWordOf(masked, section);
  if (generalWord) return restoreLiterals(generalSection(masked, section, generalWord), literals);
  const written = writtenNumber(masked, Math.abs(section.value));
  if (written === null || written.text === null) return null;
  const sign = numberSign(section, written.text, written.signsZeroDigits);
  return restoreLiterals(`${sign}${inSectionNumerals(written.text, allSections[0] ?? "", section.code)}`, literals);
};
