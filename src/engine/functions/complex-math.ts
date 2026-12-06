/**
 * Complex numbers as Excel's IM* functions read and write them: the text `x+yi` (or `x+yj`), and the
 * arithmetic and functions on it. Pure.
 */

import { compactNumberText } from "../generalNumberText";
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
  const text = compactNumberText(Math.abs(im));
  return text === "1" ? "" : text;
}

/** `value` as Excel writes it: each part in compact form (compactNumberText), a zero imaginary part left
 *  out, a zero real part left out beside a non-zero imaginary part, and an imaginary part of 1 as
 *  the suffix alone. */
export function writeComplex(value: Complex, suffix: Suffix): string {
  if (value.im === 0) return compactNumberText(value.re);
  const imaginary = `${imaginarySize(value.im)}${suffix}`;
  if (value.re === 0) return value.im < 0 ? `-${imaginary}` : imaginary;
  return `${compactNumberText(value.re)}${value.im < 0 ? "-" : "+"}${imaginary}`;
}

export const add = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
export const subtract = (a: Complex, b: Complex): Complex => ({ re: a.re - b.re, im: a.im - b.im });
export const multiply = (a: Complex, b: Complex): Complex => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
export const conjugate = (z: Complex): Complex => ({ re: z.re, im: -z.im });
export const modulus = (z: Complex): number => Math.hypot(z.re, z.im);
export const argument = (z: Complex): number => Math.atan2(z.im, z.re);
export const isZero = (z: Complex): boolean => z.re === 0 && z.im === 0;

/** The power of two that brings z's larger part near 1 (0 for z = 0). */
const shiftToOne = (z: Complex): number => (isZero(z) ? 0 : -Math.floor(Math.log2(Math.max(Math.abs(z.re), Math.abs(z.im)))));

/** z × 2^shift, exactly. */
const shifted = (z: Complex, shift: number): Complex => ({ re: timesPowerOfTwo(z.re, shift), im: timesPowerOfTwo(z.im, shift) });

/** a / b for b ≠ 0, null for b = 0. Each is first brought near 1 by a power of two, which is exact,
 *  and the quotient scaled back at the end, so nothing on the way overflows or underflows that the
 *  answer does not; `(−238+240i) / (10+24i)` stays exactly 5+12i. */
export function divide(a: Complex, b: Complex): Complex | null {
  if (isZero(b) || !finite(b)) return null;
  const [shiftA, shiftB] = [shiftToOne(a), shiftToOne(b)];
  const [p, q] = [timesPowerOfTwo(a.re, shiftA), timesPowerOfTwo(a.im, shiftA)];
  const [c, d] = [timesPowerOfTwo(b.re, shiftB), timesPowerOfTwo(b.im, shiftB)];
  const denominator = c * c + d * d;
  return shifted({ re: (p * c + q * d) / denominator, im: (q * c - p * d) / denominator }, shiftB - shiftA);
}

// From here e^x is applied in two halves, since it may pass the largest number before a factor
// below 1 brings the product back; and cosh x and sinh x are ±e^|x| / 2 to every digit.
const LARGE_EXPONENT = 700;

/** e^x · factor without e^x overflowing on the way. */
const expTimes = (x: number, factor: number): number => (Math.abs(x) < LARGE_EXPONENT ? Math.exp(x) * factor : Math.exp(x / 2) * factor * Math.exp(x / 2));

/** cosh x · factor without cosh x overflowing on the way. */
const coshTimes = (x: number, factor: number): number => (Math.abs(x) < LARGE_EXPONENT ? Math.cosh(x) * factor : expTimes(Math.abs(x), factor / 2));

/** sinh x · factor without sinh x overflowing on the way. */
const sinhTimes = (x: number, factor: number): number =>
  Math.abs(x) < LARGE_EXPONENT ? Math.sinh(x) * factor : Math.sign(x) * expTimes(Math.abs(x), factor / 2);

/** e^z. */
export const exp = (z: Complex): Complex => ({ re: expTimes(z.re, Math.cos(z.im)), im: expTimes(z.re, Math.sin(z.im)) });

/** ln |z| for z ≠ 0, without forming |z|, which passes the largest number before its logarithm does. */
function logModulus(z: Complex): number {
  const [large, small] = [Math.max(Math.abs(z.re), Math.abs(z.im)), Math.min(Math.abs(z.re), Math.abs(z.im))];
  const size = Math.hypot(z.re, z.im);
  return Number.isFinite(size) ? Math.log(size) : Math.log(large) + Math.log1p((small / large) ** 2) / 2;
}

/** ln z (principal value) for z ≠ 0, null for 0. */
export const log = (z: Complex): Complex | null => (isZero(z) ? null : { re: logModulus(z), im: argument(z) });

/** |z|^n. Where |z| itself is past the largest number it is m^n · (1 + r²)^(n/2), with m the larger
 *  part and r the smaller over it: no logarithm, whose exponential would multiply its rounding. */
function modulusToThe(z: Complex, n: number): number {
  const size = modulus(z);
  if (Number.isFinite(size)) return size ** n;
  const [large, small] = [Math.max(Math.abs(z.re), Math.abs(z.im)), Math.min(Math.abs(z.re), Math.abs(z.im))];
  return large ** n * (1 + (small / large) ** 2) ** (n / 2);
}

/** z^n through the polar form, as Excel takes it: |z|^n (cos nθ + i sin nθ). 0^n is 0 for n > 0
 *  and null (#NUM!) otherwise. */
export function power(z: Complex, n: number): Complex | null {
  if (isZero(z)) return n > 0 ? { re: 0, im: 0 } : null;
  const size = modulusToThe(z, n);
  const angle = n * argument(z);
  return { re: size * Math.cos(angle), im: size * Math.sin(angle) };
}

// ½, the power a square root takes.
const HALF = 0.5;

/** √z through the polar form: √|z| (cos θ/2 + i sin θ/2). */
export function squareRoot(z: Complex): Complex {
  const size = Number.isFinite(modulus(z)) ? Math.sqrt(modulus(z)) : modulusToThe(z, HALF);
  const angle = argument(z) / 2;
  return { re: size * Math.cos(angle), im: size * Math.sin(angle) };
}

export const sin = (z: Complex): Complex => ({ re: coshTimes(z.im, Math.sin(z.re)), im: sinhTimes(z.im, Math.cos(z.re)) });
export const cos = (z: Complex): Complex => ({ re: coshTimes(z.im, Math.cos(z.re)), im: -sinhTimes(z.im, Math.sin(z.re)) });
export const sinh = (z: Complex): Complex => ({ re: sinhTimes(z.re, Math.cos(z.im)), im: coshTimes(z.re, Math.sin(z.im)) });
export const cosh = (z: Complex): Complex => ({ re: coshTimes(z.re, Math.cos(z.im)), im: sinhTimes(z.re, Math.sin(z.im)) });

const ONE: Complex = { re: 1, im: 0 };

/** i·z, exactly: the parts swapped and one negated. */
const timesI = (z: Complex): Complex => ({ re: -z.im, im: z.re });

/** 1 / cosh z where cosh z is past the largest number: there e^(−2|x|) is below every digit, so
 *  cosh z = (e^|x| / 2)(cos y + i·sign(x)·sin y), whose reciprocal 2e^(−|x|)(cos y − i·sign(x)·sin y)
 *  may still be a (subnormal) number. */
function farSech(z: Complex): Complex {
  const size = 2 * Math.exp(-Math.abs(z.re));
  return { re: size * Math.cos(z.im), im: -Math.sign(z.re) * size * Math.sin(z.im) };
}

/** sech z = 1 / cosh z, null at a pole. */
export function sech(z: Complex): Complex | null {
  const denominator = cosh(z);
  return finite(denominator) ? divide(ONE, denominator) : farSech(z);
}

/** csch z = 1 / sinh z, null at a pole; past sinh's range sinh z = sign(x)·cosh z. */
export function csch(z: Complex): Complex | null {
  const denominator = sinh(z);
  if (finite(denominator)) return divide(ONE, denominator);
  const far = farSech(z);
  return { re: Math.sign(z.re) * far.re, im: Math.sign(z.re) * far.im };
}

/** sec z = sech(iz), as cos z = cosh(iz). */
export const sec = (z: Complex): Complex | null => sech(timesI(z));

/** csc z = i·csch(iz), as sin z = −i·sinh(iz). */
export const csc = (z: Complex): Complex | null => {
  const value = csch(timesI(z));
  return value === null ? null : timesI(value);
};

/** sin 2x and cos 2x, through sin x and cos x where 2x is past the largest number. */
function doubleAngle(x: number): { sin: number; cos: number } {
  if (Number.isFinite(2 * x)) return { sin: Math.sin(2 * x), cos: Math.cos(2 * x) };
  const [s, c] = [Math.sin(x), Math.cos(x)];
  return { sin: 2 * s * c, cos: (c - s) * (c + s) };
}

/** tan z = (sin 2x + i sinh 2y) / (cos 2x + cosh 2y), null at a pole. Dividing sin z by cos z
 *  instead costs the last digits. Past cosh's range the imaginary part is ±1 and the real part 0. */
export function tan(z: Complex): Complex | null {
  const growth = Math.cosh(2 * z.im);
  if (!Number.isFinite(growth)) return { re: 0, im: Math.sign(z.im) };
  const angle = doubleAngle(z.re);
  const denominator = angle.cos + growth;
  return denominator === 0 ? null : { re: angle.sin / denominator, im: Math.sinh(2 * z.im) / denominator };
}

/** cot z = (sin 2x − i sinh 2y) / (cosh 2y − cos 2x), null at a pole, as tan is taken. Near 0 the
 *  denominator cancels to nothing though cot z is a number, so there it is 1 / tan z. */
export function cot(z: Complex): Complex | null {
  const growth = Math.cosh(2 * z.im);
  if (!Number.isFinite(growth)) return { re: 0, im: -Math.sign(z.im) };
  const angle = doubleAngle(z.re);
  const denominator = growth - angle.cos;
  if (denominator !== 0) return { re: angle.sin / denominator, im: -Math.sinh(2 * z.im) / denominator };
  const tangent = tan(z);
  return tangent === null ? { re: 0, im: 0 } : divide(ONE, tangent);
}

/** A finite complex number, or null for one that overflowed. */
export const finiteOrNull = (z: Complex | null): Complex | null => (z !== null && finite(z) ? z : null);
