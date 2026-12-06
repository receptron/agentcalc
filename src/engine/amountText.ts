/**
 * Number text a cell would not take but VALUE and arithmetic read, as Excel's recorded answers show:
 * a percent before the number (`%5`, `%-5`), and an amount in euros (`€23`, `23€`), yen (`¥1,234`)
 * or US dollars written `US$1`, the sign perhaps before the currency (`-¥1234`). One percent at
 * most, and none beside a currency (`%5%`, `¥1%` are no number). The number itself is read by the
 * caller's `readNumber` (a plain or grouped number, its percents folded in). Pure.
 */

/** Reads a plain or grouped number, `percents` trailing percents folded into it; null when none. */
export type NumberReader = (text: string, percents: number) => number | null;

const LEADING_PERCENT = /^%\s*(.*)$/s;
const CURRENCY_FIRST = /^([-+]?)\s*(?:€|¥|US\$)\s*(.*)$/s;
const CURRENCY_LAST = /^(.*?)\s*€$/s;
const SIGNED = /^[-+]/;

/** A number with one percent before it, or null. */
function leadingPercent(text: string, readNumber: NumberReader): number | null {
  const [, rest] = LEADING_PERCENT.exec(text) ?? [];
  return rest === undefined || rest.includes("%") ? null : readNumber(rest, 1);
}

/** An amount with its currency first, a sign before the currency or after it but not both, or null. */
function currencyFirst(text: string, readNumber: NumberReader): number | null {
  const [, sign = "", amount] = CURRENCY_FIRST.exec(text) ?? [];
  if (amount === undefined || amount.includes("%") || (sign !== "" && SIGNED.test(amount))) return null;
  const value = readNumber(amount, 0);
  return value !== null && sign === "-" ? -value : value;
}

/** An amount with the euro sign after it, or null. */
function currencyLast(text: string, readNumber: NumberReader): number | null {
  const [, amount] = CURRENCY_LAST.exec(text) ?? [];
  return amount === undefined || amount.includes("%") ? null : readNumber(amount, 0);
}

/** The number `text` holds in one of these forms, or null when it holds none. */
export function amountTextValue(text: string, readNumber: NumberReader): number | null {
  const trimmed = text.trim();
  return leadingPercent(trimmed, readNumber) ?? currencyFirst(trimmed, readNumber) ?? currencyLast(trimmed, readNumber);
}
