/**
 * The colour a cell's number format draws its value in: the colour bracket of the section the value
 * is shown with (`#,##0;[Red]-#,##0` draws -5 red), chosen as the display chooses it, conditions
 * included. Text takes the text section's colour; TRUE/FALSE, errors and blanks take none. Pure.
 */

import { colourOf } from "./formatColour";
import { chooseSection, splitFormatSections, splitTextSection, tokensOf } from "./formatSections";
import { formatReadValue } from "./subnormalText";

/** The colour a section's first colour bracket names (`red`, `color12`), or null. */
function sectionColour(section: string): string | null {
  const colours = tokensOf(section)
    .filter((token) => token.isLiteral && token.source.startsWith("["))
    .map((token) => colourOf(token.source.slice(1, -1)));
  return colours.find((colour) => colour !== null) ?? null;
}

/** The section `value` is shown with under `format`, or undefined when none is. */
function shownSection(format: string, value: unknown): string | undefined {
  const { numberSections, textSection } = splitTextSection(splitFormatSections(format));
  if (typeof value === "string") return value === "" ? undefined : textSection;
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return chooseSection(formatReadValue(value), numberSections)?.code;
}

/** The colour `value` is drawn in under `format`, as `colourOf` names it; null for none. */
export function formatColourOf(format: string, value: unknown): string | null {
  const section = shownSection(format, value);
  return section === undefined ? null : sectionColour(section);
}
