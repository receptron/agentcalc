/**
 * Text written through a number format code, as Excel writes it in TEXT and in a cell alike: through the code's
 * text section (`@" x"` writes `abc x`), or as it is when the code has none (`0.00`, `yyyy-mm-dd`). Pure.
 */

import { refusesFormatCode } from "./formatCodeRefusal";
import { halfWidthFormatCode } from "./formatCodeWidth";
import { renderTextSection, splitFormatSections, splitTextSection } from "./formatSections";
import { withoutFills } from "./textFill";

/** `text` through `format`'s text section, or as it is when there is none. */
export function textThroughFormat(text: string, format: string): string {
  const { textSection } = splitTextSection(splitFormatSections(format));
  return textSection === undefined ? text : renderTextSection(textSection, text);
}

/** A text cell as it shows under its format code, read as the display reads a number's: full-width code characters
 *  as their half-width ones, and a fill `*x`, which the display draws no column for, as x once. A code TEXT refuses
 *  (`0@`) leaves the text as it is. */
export function shownText(text: string, writtenFormat: string): string {
  const code = halfWidthFormatCode(writtenFormat);
  const unfilled = withoutFills(code);
  return unfilled === null || refusesFormatCode(unfilled) ? text : textThroughFormat(text, code);
}
