/**
 * A complex number written as text, read as Excel's IM* functions read it: a real number, or a real
 * part and an imaginary size joined by `+` or `-` and ended by `i` or `j`. Each part is read by the
 * reader given, which in Excel is how VALUE reads text (spaces around it, `3%`, `1/2`), and the size
 * may carry its own sign (`3+-4i`). Pure.
 */

import type { ReadComplex, Suffix } from "./complex-math";

/** How a part's text is read as a number: null for text that is not one. */
export type PartReader = (text: string) => number | null;

function readPart(text: string, readNumber: PartReader): number | null {
  const value = readNumber(text);
  return value !== null && Number.isFinite(value) ? value : null;
}

/** The imaginary size as written: left out it is 1, a sign alone ±1. */
function imaginarySize(text: string, readNumber: PartReader): number | null {
  const bare = text.trim();
  if (bare === "" || bare === "+") return 1;
  if (bare === "-") return -1;
  return readPart(text, readNumber);
}

/** `body` split at the operator at `at`: the real part before it, the signed size after it. */
function splitAt(body: string, at: number, readNumber: PartReader): { re: number; im: number } | null {
  const re = readPart(body.slice(0, at), readNumber);
  const size = re === null ? null : imaginarySize(body.slice(at + 1), readNumber);
  if (re === null || size === null) return null;
  return { re, im: body[at] === "-" ? -size : size };
}

/** The positions past the start where an operator may join the real part to the imaginary one. */
const operatorPositions = (body: string): number[] => body.split("").flatMap((char, at) => (at > 0 && (char === "+" || char === "-") ? [at] : []));

/** The text before the suffix: split at the first operator where both sides read, else all of it the size. */
function imaginaryText(body: string, suffix: Suffix, readNumber: PartReader): ReadComplex | null {
  const split = operatorPositions(body).reduce<{ re: number; im: number } | null>((found, at) => found ?? splitAt(body, at, readNumber), null);
  if (split !== null) return { value: split, suffix };
  const size = imaginarySize(body, readNumber);
  return size === null ? null : { value: { re: 0, im: size }, suffix };
}

/** `text` as a complex number, or null when it is not one Excel reads. */
export function parseComplex(text: string, readNumber: PartReader): ReadComplex | null {
  const last = text.at(-1);
  if (last === "i" || last === "j") return imaginaryText(text.slice(0, -1), last, readNumber);
  const re = readPart(text, readNumber);
  return re === null ? null : { value: { re, im: 0 }, suffix: null };
}
