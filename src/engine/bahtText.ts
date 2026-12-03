/**
 * BAHTTEXT's rule: a number written in Thai as baht and satang. Pure.
 */

import { roundTo } from "./math-ops";

const DIGITS = ["", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
/** The places of a group's digits, from its hundred-thousands down to its tens. */
const PLACES = ["แสน", "หมื่น", "พัน", "ร้อย", "สิบ"];
const TEN = "สิบ";
const TWENTY_DIGIT = "ยี่";
const LAST_ONE = "เอ็ด";
const MILLION = "ล้าน";
const ZERO = "ศูนย์";
const BAHT = "บาท";
const SATANG = "สตางค์";
const EXACTLY = "ถ้วน";
const MINUS = "ลบ";

const GROUP_DIGITS = 6;
const SATANG_DECIMALS = 2;
const SATANG_PER_BAHT = 100;
const TWO = 2;

/** One digit before its place within a group: a 1 in the tens is "ten" alone, a 2 there "yi". */
function placedDigit(digit: number, place: string): string {
  if (place !== TEN) return DIGITS[digit] + place;
  if (digit === 1) return TEN;
  return (digit === TWO ? TWENTY_DIGIT : DIGITS[digit]) + TEN;
}

/** A group of up to six digits. A 1 in the ones is "et" after another digit, or in a later group. */
function groupText(group: string, later: boolean): string {
  const digits = group.padStart(GROUP_DIGITS, "0").split("").map(Number);
  const ones = digits.pop() ?? 0;
  const placed = digits.map((digit, index) => (digit === 0 ? "" : placedDigit(digit, PLACES[index] ?? ""))).join("");
  const onesText = ones === 1 && (placed !== "" || later) ? LAST_ONE : DIGITS[ones];
  return placed + onesText;
}

/** Whole digits in groups of six from the right, each group after the first behind "million". */
function wholeText(digits: string): string {
  const firstLength = digits.length % GROUP_DIGITS || GROUP_DIGITS;
  const rest = digits.slice(firstLength).match(new RegExp(`\\d{${GROUP_DIGITS}}`, "g")) ?? [];
  return [groupText(digits.slice(0, firstLength), false), ...rest.map((group) => MILLION + groupText(group, true))].join("");
}

/** `value` in Thai: the baht, then "exactly" or the satang. */
export function bahtText(value: number): string {
  const rounded = roundTo(Math.abs(value), SATANG_DECIMALS);
  const baht = Math.trunc(rounded);
  const satang = Math.round((rounded - baht) * SATANG_PER_BAHT);
  if (baht === 0 && satang === 0) return ZERO + BAHT + EXACTLY;
  const sign = value < 0 ? MINUS : "";
  const bahtPart = baht === 0 ? "" : wholeText(BigInt(baht).toString()) + BAHT;
  return sign + bahtPart + (satang === 0 ? EXACTLY : groupText(String(satang), false) + SATANG);
}
