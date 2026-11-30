/** Thousands separators for a run of digits. Pure: digits in, grouped digits out. */

const THOUSANDS_GROUP_SIZE = 3;

/**
 * Insert thousands separators into a run of digits ("1234567" → "1,234,567").
 * Regex free on purpose: the classic `\B(?=(\d{3})+(?!\d))` lookahead
 * backtracks badly on a long run of digits.
 */
export const groupThousands = (digits: string): string =>
  Array.from(digits).reduce((grouped, digit, index) => {
    const needsSeparator = index > 0 && (digits.length - index) % THOUSANDS_GROUP_SIZE === 0;
    return needsSeparator ? `${grouped},${digit}` : `${grouped}${digit}`;
  }, "");
