/**
 * Complex numbers as Excel's IM* functions read and write them: the text `x+yi` (or `x+yj`), and the
 * arithmetic and functions on it. Pure.
 */

import { generalNumberText } from "../generalNumberText";
import { timesPowerOfTwo } from "./scaledNumber";

export interface Complex {
  readonly re: number;
  readonly im: number;
}

export type Suffix = "i" | "j";

/** A complex number read from text, with the suffix it was written with (null for a real number). */
export interface ReadComplex {
  readonly value: Complex;
  readonly suffix: Suffix | null;
}

const UNSIGNED = String.raw`(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?`;
const REAL_ONLY = new RegExp(`^[+-]?${UNSIGNED}$`);
// An optional real part (followed by the imaginary part's sign), the imaginary part's sign and size
// (either may be left out: `i`, `-j`), then the suffix.
const WITH_IMAGINARY = new RegExp(`^(?:([+-]?${UNSIGNED})(?=[+-]))?([+-]?)(${UNSIGNED})?([ij])$`);

const finite = (value: Complex): boolean => Number.isFinite(value.re) && Number.isFinite(value.im);

/** `text` as a complex number, or null when it is not one Excel reads. */
export function parseComplex(text: string): ReadComplex | null {
  if (REAL_ONLY.test(text)) {
    const re = Number(text);
    return Number.isFinite(re) ? { value: { re, im: 0 }, suffix: null } : null;
  }
  const match = WITH_IMAGINARY.exec(text);
  if (match === null) return null;
  const [, realText, sign, sizeText, suffixText] = match;
  const size = sizeText === undefined ? 1 : Number(sizeText);
  const value = { re: realText === undefined ? 0 : Number(realText), im: sign === "-" ? -size : size };
  const suffix: Suffix = suffixText === "j" ? "j" : "i";
  return finite(value) ? { value, suffix } : null;
}

/** The imaginary part's size as written: left out when it reads as 1. */
function imaginarySize(im: number): string {
  const text = generalNumberText(Math.abs(im));
  return text === "1" ? "" : text;
}

/** `value` as Excel writes it: each part as General writes a number, a zero imaginary part left
 *  out, a zero real part left out beside a non-zero imaginary part, and an imaginary part of 1 as
 *  the suffix alone. */
export function writeComplex(value: Complex, suffix: Suffix): string {
  if (value.im === 0) return generalNumberText(value.re);
  const imaginary = `${imaginarySize(value.im)}${suffix}`;
  if (value.re === 0) return value.im < 0 ? `-${imaginary}` : imaginary;
  return `${generalNumberText(value.re)}${value.im < 0 ? "-" : "+"}${imaginary}`;
}

export const add = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
export const subtract = (a: Complex, b: Complex): Complex => ({ re: a.re - b.re, im: a.im - b.im });
export const multiply = (a: Complex, b: Complex): Complex => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
export const conjugate = (z: Complex): Complex => ({ re: z.re, im: -z.im });
export const modulus = (z: Complex): number => Math.hypot(z.re, z.im);
export const argument = (z: Complex): number => Math.atan2(z.im, z.re);
export const isZero = (z: Complex): boolean => z.re === 0 && z.im === 0;

/** a / b for b ≠ 0, null for b = 0. Both are scaled by a power of two near b's size first, which is
 *  exact, so b's squares neither overflow nor underflow; `(−238+240i) / (10+24i)` stays exactly 5+12i. */
export function divide(a: Complex, b: Complex): Complex | null {
  if (isZero(b) || !finite(b)) return null;
  const shift = -Math.floor(Math.log2(Math.max(Math.abs(b.re), Math.abs(b.im))));
  const [c, d] = [timesPowerOfTwo(b.re, shift), timesPowerOfTwo(b.im, shift)];
  const [p, q] = [timesPowerOfTwo(a.re, shift), timesPowerOfTwo(a.im, shift)];
  const denominator = c * c + d * d;
  return { re: (p * c + q * d) / denominator, im: (q * c - p * d) / denominator };
}

/** e^z. */
export const exp = (z: Complex): Complex => {
  const size = Math.exp(z.re);
  return { re: size * Math.cos(z.im), im: size * Math.sin(z.im) };
};

/** ln z (principal value) for z ≠ 0, null for 0. */
export const log = (z: Complex): Complex | null => (isZero(z) ? null : { re: Math.log(modulus(z)), im: argument(z) });

/** z^n through the polar form, as Excel takes it: |z|^n (cos nθ + i sin nθ). 0^n is 0 for n > 0
 *  and null (#NUM!) otherwise. */
export function power(z: Complex, n: number): Complex | null {
  if (isZero(z)) return n > 0 ? { re: 0, im: 0 } : null;
  const size = modulus(z) ** n;
  const angle = n * argument(z);
  return { re: size * Math.cos(angle), im: size * Math.sin(angle) };
}

/** √z through the polar form: √|z| (cos θ/2 + i sin θ/2). */
export function squareRoot(z: Complex): Complex {
  const size = Math.sqrt(modulus(z));
  const angle = argument(z) / 2;
  return { re: size * Math.cos(angle), im: size * Math.sin(angle) };
}

export const sin = (z: Complex): Complex => ({ re: Math.sin(z.re) * Math.cosh(z.im), im: Math.cos(z.re) * Math.sinh(z.im) });
export const cos = (z: Complex): Complex => ({ re: Math.cos(z.re) * Math.cosh(z.im), im: -Math.sin(z.re) * Math.sinh(z.im) });
export const sinh = (z: Complex): Complex => ({ re: Math.sinh(z.re) * Math.cos(z.im), im: Math.cosh(z.re) * Math.sin(z.im) });
export const cosh = (z: Complex): Complex => ({ re: Math.cosh(z.re) * Math.cos(z.im), im: Math.sinh(z.re) * Math.sin(z.im) });

const ONE: Complex = { re: 1, im: 0 };

/** 1 / f(z), or null where f(z) is 0 (a pole). Where f(z) is past the largest number (cosh of a
 *  large real part, sin of a large imaginary one), 1 / f(z) is below the smallest, so 0. */
export const reciprocalOf =
  (f: (z: Complex) => Complex) =>
  (z: Complex): Complex | null => {
    const denominator = f(z);
    return finite(denominator) ? divide(ONE, denominator) : { re: 0, im: 0 };
  };

/** tan z = (sin 2x + i sinh 2y) / (cos 2x + cosh 2y), null at a pole. Dividing sin z by cos z
 *  instead costs the last digits. Past cosh's range the imaginary part is ±1 and the real part 0. */
export function tan(z: Complex): Complex | null {
  const growth = Math.cosh(2 * z.im);
  if (!Number.isFinite(growth)) return { re: 0, im: Math.sign(z.im) };
  const denominator = Math.cos(2 * z.re) + growth;
  return denominator === 0 ? null : { re: Math.sin(2 * z.re) / denominator, im: Math.sinh(2 * z.im) / denominator };
}

/** cot z = (sin 2x − i sinh 2y) / (cosh 2y − cos 2x), null at a pole, as tan is taken. */
export function cot(z: Complex): Complex | null {
  const growth = Math.cosh(2 * z.im);
  if (!Number.isFinite(growth)) return { re: 0, im: -Math.sign(z.im) };
  const denominator = growth - Math.cos(2 * z.re);
  return denominator === 0 ? null : { re: Math.sin(2 * z.re) / denominator, im: -Math.sinh(2 * z.im) / denominator };
}

/** A finite complex number, or null for one that overflowed. */
export const finiteOrNull = (z: Complex | null): Complex | null => (z !== null && finite(z) ? z : null);
