/**
 * Locale tag spellings TEXT refuses, as Excel records them: a tag that is no run of letter and digit
 * subtags joined by `-` (`[$--411]`, `[$-€-407]`), a `,` with no number after it (`[$-ja-JP,]`), the
 * system date or time tag after a language (`[$-ja-JP-x-sysdate]`), and a second tag in one section.
 * Pure: a bracket's content in, a yes or no out.
 */

// The tag after a currency bracket's first `-`: subtags, then perhaps `,` and a number (`th-TH,107`).
const TAG = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:,\d+)?$/i;
// The system date and time tags stand alone (`[$-x-sysdate]`); after a language they are refused.
const SYSTEM_TAG_AFTER_LANGUAGE = /.-x-sys(?:date|time)$/i;
const TAG_MARK = "-";

/** The locale tag of a `$` bracket's content (`$€-407` → `407`), or undefined for a currency alone. */
const tagOf = (content: string): string | undefined => {
  const mark = content.indexOf(TAG_MARK);
  return content.startsWith("$") && mark !== -1 ? content.slice(mark + 1) : undefined;
};

/** Whether a bracket's content holds a locale tag (`$-411`, `$€-407`, `$-`). */
export const holdsLocaleTag = (content: string): boolean => tagOf(content) !== undefined;

/** Whether a `$` bracket's content is spelled as Excel reads it: a currency alone, or a well-formed tag. */
export function isWellFormedCurrencyBracket(content: string): boolean {
  const tag = tagOf(content);
  return tag === undefined || tag === "" || (TAG.test(tag) && !SYSTEM_TAG_AFTER_LANGUAGE.test(tag));
}
