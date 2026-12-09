// Date text with a numeric month, generated, and the formulas that read such text: the inputs on which
// the default, day-first and month-first orders can part.

import { pick, type Random } from "./seededRandom";

const SEPARATORS = ["/", "-", " / ", ".", " "];
const MONTH_NAMES = ["Jan", "march", "Sept"];
const TIMES = ["", " 1:30", " 13:05:09", " 6 PM"];
const DIGIT_WIDTHS = [1, 1, 2, 2, 3, 4];
const LARGEST_PART = 40;
const FOUR_DIGIT_BASE = 1890;
const FOUR_DIGIT_SPAN = 200;
const FOUR_DIGITS = 4;
const THREE_PART_SHARE = 0.6;
const NAMED_SHARE = 0.1;

/** One number of a date as text: small, two-digit, or a year. */
function part(random: Random): string {
  const width = pick(random, DIGIT_WIDTHS);
  if (width >= FOUR_DIGITS) return String(FOUR_DIGIT_BASE + Math.floor(random() * FOUR_DIGIT_SPAN));
  return String(Math.floor(random() * LARGEST_PART)).padStart(width, "0");
}

/** Date text with two or three numbers (one perhaps a month name), a separator, and perhaps a time. */
export function dateText(random: Random): string {
  const count = random() < THREE_PART_SHARE ? 3 : 2;
  const parts = Array.from({ length: count }, () => part(random));
  const named = random() < NAMED_SHARE ? parts.with(1, pick(random, MONTH_NAMES)) : parts;
  return `${named.join(pick(random, SEPARATORS))}${pick(random, TIMES)}`;
}

const READERS = [
  (text: string) => `=DATEVALUE("${text}")`,
  (text: string) => `=VALUE("${text}")`,
  (text: string) => `="${text}"+0`,
  (text: string) => `=YEAR("${text}")`,
  (text: string) => `=TIMEVALUE("${text}")`,
  (text: string) => `=TEXT("${text}","yyyy-mm-dd")`,
  (text: string) => `=COUNTIF(A1:A3,"${text}")`,
  (text: string) => `=COUNTIF(A1:A3,">=${text}")`,
  (text: string) => `=DAYS("${text}","2000-01-01")`,
];

/** A formula that reads `text` as a date one way or another. */
export const dateReadingFormula = (random: Random, text: string): string => pick(random, READERS)(text);
