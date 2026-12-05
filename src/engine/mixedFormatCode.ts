/**
 * A TEXT format section that mixes date or time codes with digit placeholders (`mm###`, `0.00 d`)
 * is not a code Excel renders: its TEXT answers #VALUE!.
 */

import { chooseSection, maskLiterals, splitFormatSections, splitTextSection } from "./formatSections";

// The letters Excel reads as date and time parts outside quotes: year, month or minute, day,
// hour, second, and the meridiem A/P (AM/PM holds an `m`). An elapsed `[h]`, `[mm]` or `[ss]` keeps its letter.
const DATE_PART = /[ymdhs]|a\/p/i;
// A fraction of a second (`ss.000`, `[ss].00`) is the one place a date code holds `0`s.
const SECOND_FRACTION = /(s\]?)\.0+/gi;
const DIGIT_PLACEHOLDER = /[0#?]/;
// A bracket that is not an elapsed unit (`[DBNum1]`, an unread locale code) names no date part.
const OTHER_BRACKET = /\[(?![hms]+\])[^\]]*\]/gi;

/** Whether one section's code holds both a date or time part and a digit placeholder, its quoted
 *  and escaped text, colours, conditions and other brackets aside. */
export const mixesDateAndDigits = (sectionCode: string): boolean => {
  const code = maskLiterals(sectionCode).masked.replace(OTHER_BRACKET, "").replace(SECOND_FRACTION, "$1");
  return DATE_PART.test(code) && DIGIT_PLACEHOLDER.test(code);
};

/** Whether the section TEXT formats `value` with mixes date codes and digit placeholders. */
export const chosenSectionMixes = (value: number, format: string): boolean => {
  const section = chooseSection(value, splitTextSection(splitFormatSections(format)).numberSections);
  return section !== null && mixesDateAndDigits(section.code);
};
