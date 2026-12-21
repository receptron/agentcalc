/**
 * Excel number-format patterns for the TEXT function, and for the cell display
 * (`formatter.formatNumber`): Excel writes a number code the same way in both, except the minus of a negative
 * written as zeros only, which the display keeps and TEXT drops (roundedZeroMinus.ts).
 */

import {
  chooseSection,
  GENERAL_NAME,
  type ChosenSection,
  isOnlyLiterals,
  maskLiterals,
  restoreLiterals,
  splitFormatSections,
  splitTextSection,
} from "./formatSections";
import { readNumberLayout, writeNumberLayout, writesDigitlessExponent } from "./numberLayout";
import { formatReadValue, writesNoDigits } from "./subnormalText";
import { generalDisplayText } from "./generalDisplayText";
import { readFractionLayout, writeFraction } from "./fractionLayout";
import { textLetterRun } from "./formatCodeLetters";
import { digitByDigit, generalDigits, generalNumerals } from "./doubleByteNumerals";
import { sectionNumerals, type SectionNumerals } from "./sectionNumerals";
import { numberMinus, type RoundedZeroSign } from "./roundedZeroMinus";

// A bracket no reader took (an elapsed `[h]`) leaves a General section unread, as it leaves a number section.
const UNREAD_BRACKET = /\[/;
// What a section without placeholders may hold besides letters to be text: a placeholder, `@`, a
// fraction's `/`, the scaling `%` `,` `.`, a bracket left unread, or a code letter makes it something else.
const CODE_CHARACTER = /[0#?@/%,.[\]\p{L}]/u;

/** Whether a masked section is text holding letters that are no code (`x`, `TTTT`, `Основной`), and no code. */
const isTextLetters = (masked: string): boolean => {
  // By UTF-16 unit, as textLetterRun indexes: half of a surrogate pair is neither a letter nor a code character.
  const characters = masked.split("");
  const isText = characters.every((char, index) => textLetterRun(masked, index) > 0 || !CODE_CHARACTER.test(char));
  return isText && characters.some((_, index) => textLetterRun(masked, index) > 0);
};

interface WrittenNumber {
  text: string | null;
  /** Whether a negative number shows its sign though no digit written is above 0: a number with no
   *  digits (subnormalText.ts) in exponent form or as a fraction (`-0.00E-01`, `-0    `). */
  signsZeroDigits: boolean;
}

/** A masked number section written for `magnitude`: digit placeholders, else a fraction; null when
 *  it is neither. */
const writtenNumber = (masked: string, magnitude: number): WrittenNumber | null => {
  const layout = readNumberLayout(masked);
  if (layout) return { text: writeNumberLayout(layout, magnitude), signsZeroDigits: writesDigitlessExponent(layout, magnitude) };
  const fraction = readFractionLayout(masked);
  return fraction ? { text: writeFraction(fraction, magnitude), signsZeroDigits: writesNoDigits(magnitude) } : null;
};

/** The magnitude as General writes it under a `[DBNum]`: every digit with place units (doubleByteNumerals.ts),
 *  General's own text past what plain decimals show. */
const doubleByteGeneral = (magnitude: number, reading: SectionNumerals): string => {
  const digits = generalDigits(magnitude);
  const written = digits === null ? null : generalNumerals(digits, reading.numerals);
  return written ?? generalDisplayText(magnitude);
};

/** The magnitude as General writes it: under a locale code's numerals, General's text in them, with place
 *  units where they write them and it is a plain decimal (`十万一`, but `一E+一二`). */
const generalText = (magnitude: number, reading: SectionNumerals | null): string => {
  if (reading?.isDoubleByte) return doubleByteGeneral(magnitude, reading);
  const text = generalDisplayText(magnitude);
  if (reading === null) return text;
  return generalNumerals(text, reading.numerals) ?? digitByDigit(text, reading.numerals);
};

/** A section holding a General name: the number as the General display writes it, in the section's text;
 *  a number with no digits (subnormalText.ts) as 0, without a sign. */
const generalSection = (masked: string, section: ChosenSection, reading: SectionNumerals | null): string => {
  const magnitude = writesNoDigits(Math.abs(section.value)) ? 0 : Math.abs(section.value);
  const sign = section.showsSign && section.value < 0 && magnitude !== 0 ? "-" : "";
  return masked.replace(GENERAL_NAME, `${sign}${generalText(magnitude, reading)}`);
};

/** The minus a section's written number takes (roundedZeroMinus.ts). It stands in front of everything the section
 *  writes, currency included (-$1,234.50). */
const numberSign = (section: ChosenSection, written: WrittenNumber & { text: string }, roundedZero: RoundedZeroSign): string =>
  numberMinus(
    {
      showsMinus: section.showsSign && section.value < 0,
      writtenDigits: written.text,
      signsZeroDigits: written.signsZeroDigits,
      hasNoDigits: writesNoDigits(Math.abs(section.value)),
    },
    roundedZero,
  );

/** Written digits in the section's numerals (sectionNumerals.ts). */
const inSectionNumerals = (written: string, reading: SectionNumerals | null): string => (reading === null ? written : digitByDigit(written, reading.numerals));

/**
 * Render a number the way Excel's TEXT does: the digit placeholders and what
 * stands around them (numberLayout.ts), literal text such as `$`, `"USD"` or `_)`,
 * `General`, and the positive;negative;zero sections (a text section is skipped).
 *
 * Returns `null` for a format code it does not render, so the caller can keep
 * its own fallback rather than inventing a plausible wrong string. `roundedZero` says whether a negative whose
 * digits round to zero keeps its minus: the cell display's "kept", TEXT's "dropped".
 */
export const formatWithPattern = (value: number, pattern: string, roundedZero: RoundedZeroSign = "kept"): string | null => {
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
  const reading = sectionNumerals(allSections[0] ?? "", section.code);
  if (GENERAL_NAME.test(masked)) return UNREAD_BRACKET.test(masked) ? null : restoreLiterals(generalSection(masked, section, reading), literals);
  const written = writtenNumber(masked, Math.abs(section.value));
  if (written === null || written.text === null) return null;
  const sign = numberSign(section, { ...written, text: written.text }, roundedZero);
  return restoreLiterals(`${sign}${inSectionNumerals(written.text, reading)}`, literals);
};
