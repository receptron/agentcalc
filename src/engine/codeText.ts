/**
 * Text that looks like a number but is a code, kept as text wherever it is read: a leading zero
 * (`007`, `01234`, a zip code) or a whole number with more digits than a number holds exactly (a
 * 20-digit ID). Reading either as a number loses what the text says. Pure.
 */

// `007`, `-01.5`, `$05`: a code with a leading zero.
const LEADING_ZERO = /^[-+]?\$?0\d/;
const WHOLE_NUMBER = /^[-+]?(\d+)$/;

/** Whether reading `text` as a number would change its digits: a whole number past what a number holds exactly. */
function losesDigits(text: string): boolean {
  const digits = WHOLE_NUMBER.exec(text)?.[1];
  return digits !== undefined && String(Number(digits)) !== digits;
}

/** Whether `text` (trimmed) is a code that stays text rather than the number it spells. */
export function isCodeText(text: string): boolean {
  const trimmed = text.trim();
  return LEADING_ZERO.test(trimmed) || losesDigits(trimmed);
}
