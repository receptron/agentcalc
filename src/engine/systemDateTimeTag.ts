/**
 * The system date and time tags, as Mac Excel ja-JP writes them: a first section whose locale tag is
 * `[$-F800]` or `[$-x-sysdate]` (any LCID whose low 16 bits are F800) writes the host's long date in place
 * of its own code, and `[$-F400]` or `[$-x-systime]` the host's time. Pure: a format code in, a code out.
 */

import { localeTagOf } from "./localeNames";
import { hasTextPlaceholder, sectionCondition, splitFormatSections, tokensOf } from "./formatSections";
import { isColourName } from "./formatColour";

type SystemKind = "date" | "time";

// The host is Mac ja-JP: its long date carries the weekday, its time the 24-hour clock.
const SYSTEM_CODES: Readonly<Record<SystemKind, string>> = { date: 'yyyy"年"m"月"d"日" aaaa', time: "h:mm:ss" };
const SYSTEM_NAMES: Readonly<Record<string, SystemKind>> = { "x-sysdate": "date", "x-systime": "time" };
const SYSTEM_LOCALES: Readonly<Record<number, SystemKind>> = { 0xf800: "date", 0xf400: "time" };
const HEX = /^[0-9a-f]+$/i;
// An LCID's low 16 bits, its last four hex digits, name the locale; the system tags are two of them.
const LOCALE_HEX_DIGITS = 4;
const HEX_RADIX = 16;
const SECTION_SEPARATOR = ";";

/** Whether a locale tag (`F800`, `10F800`, `x-systime`) is a system one, and which. */
export function systemKindOf(tag: string): SystemKind | undefined {
  const named = SYSTEM_NAMES[tag.toLowerCase()];
  if (named !== undefined || !HEX.test(tag)) return named;
  return SYSTEM_LOCALES[Number.parseInt(tag.slice(-LOCALE_HEX_DIGITS), HEX_RADIX)];
}

/** Whether a token's bracket is a colour or a condition, which choose and paint a section and stay. */
const isKeptBracket = (source: string): boolean => source.startsWith("[") && (isColourName(source.slice(1, -1)) || sectionCondition(source) !== undefined);

/** The system code a first section writes, its colours and conditions kept; undefined for no system tag. */
function systemSection(section: string): string | undefined {
  const kind = systemKindOf(localeTagOf(section) ?? "");
  if (kind === undefined || hasTextPlaceholder(section)) return undefined;
  const kept = tokensOf(section).filter((token) => token.isLiteral && isKeptBracket(token.source));
  return kept.map((token) => token.source).join("") + SYSTEM_CODES[kind];
}

/** `code` with a first section under a system tag written as the system code; any other code as it is. */
export function withSystemDateTime(code: string): string {
  const sections = splitFormatSections(code);
  const system = systemSection(sections[0] ?? "");
  return system === undefined ? code : [system, ...sections.slice(1)].join(SECTION_SEPARATOR);
}
