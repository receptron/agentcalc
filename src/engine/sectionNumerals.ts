/**
 * The numerals a format section writes in: its `[DBNumN]`, else the first section's locale code's
 * numeral system. A `[DBNum]` reads in ja-JP, except in a later section without a tag of its own under a
 * tagged first section, where it reads in that tag's language (`[$-412]0;[DBNum4]0` writes Korean,
 * `[$-409]0;[DBNum1]0` ASCII). Pure: sections in, numerals out.
 */

import { doubleByteSystemOf } from "./doubleByteNumerals";
import { hasLocaleTag, tagLocaleOf } from "./localeNames";
import { numeralSystemOf } from "./numeralSystems";
import { doubleByteStyle, type Numerals } from "./numeralStyles";

export interface SectionNumerals {
  numerals: Numerals;
  /** Whether a `[DBNum]` chose them (General then writes 15 digits), not a locale code. */
  isDoubleByte: boolean;
}

const HOST_LANGUAGE = "ja";

/** The language a tag's `[DBNum]` reads in: `zh` by its script, any other as its ISO code ("" for none). */
function doubleByteLanguage(firstSection: string): string {
  const locale = tagLocaleOf(firstSection);
  if (locale === null) return "";
  if (locale.language !== "zh") return locale.language;
  return locale.isTraditional ? "zh-TW" : "zh-CN";
}

/** The language a section's `[DBNum]` reads in. */
const readingLanguage = (firstSection: string, section: string): string =>
  hasLocaleTag(section) || !hasLocaleTag(firstSection) ? HOST_LANGUAGE : doubleByteLanguage(firstSection);

/** The numerals `section` writes in, or null for ASCII digits written as they stand. */
export function sectionNumerals(firstSection: string, section: string): SectionNumerals | null {
  const level = doubleByteSystemOf(section);
  if (level !== null) return { numerals: doubleByteStyle(level, readingLanguage(firstSection, section)), isDoubleByte: true };
  const system = numeralSystemOf(firstSection);
  return system === null ? null : { numerals: system, isDoubleByte: false };
}
