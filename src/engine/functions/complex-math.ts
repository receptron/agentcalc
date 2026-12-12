/**
 * Complex numbers as Excel's IM* functions write them, the text `x+yi` (or `x+yj`), and the arithmetic
 * and functions on them; complexText.ts reads the text. Pure.
 */

import { compactNumberText } from "../generalNumberText";
import { flushedSubnormal } from "../subnormalFlush";
import { isCircularPart, shortcutSquaredModulusOf, squaredModulusOf } from "./complexModulus";
import { timesPowerOfTwo } from "./scaledNumber";
import type { Complex } from "./complexNumber";

export type Suffix = "i" | "j";

/** A complex number read from text, with the suffix it was written with (null for a real number). */
export interface ReadComplex {
  readonly value: Complex;
  readonly suffix: Suffix | null;
}

const finite = (value: Complex): boolean => Number.isFinite(value.re) && Number.isFinite(value.im);

/** The imaginary part's size as written: left out when it reads as 1. */
function imaginarySize(im: number): string {
  const text = compactNumberText(Math.abs(im));
  return text === "1" ? "" : text;
}

/** A real value as a number (−0 as 0), any other as IM text with the suffix i, as the IM functions write it. */
export const complexCell = (value: Complex): number | string => (value.im === 0 ? value.re + 0 : writeComplex(value, "i"));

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

/** `rule`, null (#NUM!) where the part it takes sin and cos of is past their limit. */
const circular =
  (partOf: (z: Complex) => number, rule: (z: Complex) => Complex) =>
  (z: Complex): Complex | null =>
    isCircularPart(partOf(z)) ? rule(z) : null;

const realPart = (z: Complex): number => z.re;
const imaginaryPart = (z: Complex): number => z.im;

// Past this e^x overflows; Excel's IMEXP holds it at the largest number when z has an imaginary part.
const OVERFLOW_EXPONENT = Math.log(Number.MAX_VALUE);

/** e^re · factor as IMEXP takes it: e^re past the largest number is held at it unless `held` is false. */
export const heldExpTimes = (x: number, factor: number, held: boolean): number =>
  held && x > OVERFLOW_EXPONENT ? Number.MAX_VALUE * factor : expTimes(x, factor);

/** e^z; e^re held at the largest number for a z with an imaginary part (`IMEXP("1e3+1i")`), a real one's overflow #NUM!. */
export const exp = circular(imaginaryPart, (z) => {
  const held = z.im !== 0;
  return { re: heldExpTimes(z.re, Math.cos(z.im), held), im: heldExpTimes(z.re, Math.sin(z.im), held) };
});

/** ln z (principal value), null where Excel's squared modulus overflows or vanishes (z = 0 among them). */
export function log(z: Complex): Complex | null {
  if (shortcutSquaredModulusOf(z) !== "finite") return null;
  return { re: Math.log(modulus(z)), im: argument(z) };
}

/** `size` · (cos `angle` + i sin `angle`), each part flushed to 0 when subnormal, as Excel's multiply. */
const polar = (size: number, angle: number): Complex => ({ re: flushedSubnormal(size * Math.cos(angle)), im: flushedSubnormal(size * Math.sin(angle)) });

/** z^n through the polar form, as Excel takes it: |z|^n (cos nθ + i sin nθ). A zero modulus to a
 *  positive power is 0, to any other null (#NUM!), as is an overflowing one. */
export function power(z: Complex, n: number): Complex | null {
  const squared = shortcutSquaredModulusOf(z);
  if (squared === "overflow") return null;
  if (squared === "vanished") return n > 0 ? { re: 0, im: 0 } : null;
  return polar(modulus(z) ** n, n * argument(z));
}

/** √z through the polar form: √|z| (cos θ/2 + i sin θ/2); 0 for a zero modulus, null for an
 *  overflowing one, which IMSQRT forms even for a pure real or pure imaginary number. */
export function squareRoot(z: Complex): Complex | null {
  const squared = squaredModulusOf(z);
  if (squared === "overflow") return null;
  return squared === "vanished" ? { re: 0, im: 0 } : polar(Math.sqrt(modulus(z)), argument(z) / 2);
}

const sineOf = (z: Complex): Complex => ({ re: coshTimes(z.im, Math.sin(z.re)), im: sinhTimes(z.im, Math.cos(z.re)) });
const cosineOf = (z: Complex): Complex => ({ re: coshTimes(z.im, Math.cos(z.re)), im: -sinhTimes(z.im, Math.sin(z.re)) });
const hyperbolicSineOf = (z: Complex): Complex => ({ re: sinhTimes(z.re, Math.cos(z.im)), im: coshTimes(z.re, Math.sin(z.im)) });
const hyperbolicCosineOf = (z: Complex): Complex => ({ re: coshTimes(z.re, Math.cos(z.im)), im: sinhTimes(z.re, Math.sin(z.im)) });

export const sin = circular(realPart, sineOf);
export const cos = circular(realPart, cosineOf);
export const sinh = circular(imaginaryPart, hyperbolicSineOf);
export const cosh = circular(imaginaryPart, hyperbolicCosineOf);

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

/** 1 / `denominator`: past the largest number `far`; null at a pole or past the circular limit. */
function reciprocal(z: Complex, denominator: Complex, far: () => Complex): Complex | null {
  if (!finite(denominator)) return far();
  return isCircularPart(z.im) ? divide(ONE, denominator) : null;
}

/** sech z = 1 / cosh z, null at a pole. */
export const sech = (z: Complex): Complex | null => reciprocal(z, hyperbolicCosineOf(z), () => farSech(z));

/** csch z = 1 / sinh z, null at a pole; past sinh's range sinh z = sign(x)·cosh z. */
export function csch(z: Complex): Complex | null {
  const far = (): Complex => {
    const coshReciprocal = farSech(z);
    return { re: Math.sign(z.re) * coshReciprocal.re, im: Math.sign(z.re) * coshReciprocal.im };
  };
  return reciprocal(z, hyperbolicSineOf(z), far);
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
 *  instead costs the last digits. Past cosh's range the imaginary part is ±1 and the real part 0,
 *  whatever x; short of it, x past the circular limit is null. */
export function tan(z: Complex): Complex | null {
  const growth = Math.cosh(2 * z.im);
  if (!Number.isFinite(growth)) return { re: 0, im: Math.sign(z.im) };
  if (!isCircularPart(z.re)) return null;
  const angle = doubleAngle(z.re);
  const denominator = tanDenominator(z, growth, angle.cos);
  return denominator === 0 ? null : { re: angle.sin / denominator, im: Math.sinh(2 * z.im) / denominator };
}

/** Below this, cosh 2y ± cos 2x has cancelled digits, as cosh 2y and ∓cos 2x are both near 1. */
const CANCELLING_DENOMINATOR = 1;
/** The smallest normal double: a denominator below it has lost digits to underflow. */
const SMALLEST_NORMAL = 2 ** -1022;

/** cosh 2y + cos 2x, through the equal 2(sinh² y + cos² x) where the sum would cancel. */
function tanDenominator(z: Complex, growth: number, angleCos: number): number {
  const sum = growth + angleCos;
  return sum < CANCELLING_DENOMINATOR ? 2 * (Math.sinh(z.im) ** 2 + Math.cos(z.re) ** 2) : sum;
}

/** cosh 2y − cos 2x, through the equal 2(sinh² y + sin² x) where the difference would cancel. */
function cotDenominator(z: Complex, growth: number, angleCos: number): number {
  const difference = growth - angleCos;
  return difference < CANCELLING_DENOMINATOR ? 2 * (Math.sinh(z.im) ** 2 + Math.sin(z.re) ** 2) : difference;
}

/** cot z = (sin 2x − i sinh 2y) / (cosh 2y − cos 2x), null at a pole, as tan is taken. Where the
 *  denominator underflows (subnormal or 0) though cot z is a number, it is 1 / tan z. */
export function cot(z: Complex): Complex | null {
  const growth = Math.cosh(2 * z.im);
  if (!Number.isFinite(growth)) return { re: 0, im: -Math.sign(z.im) };
  if (!isCircularPart(z.re)) return null;
  const angle = doubleAngle(z.re);
  const denominator = cotDenominator(z, growth, angle.cos);
  if (denominator >= SMALLEST_NORMAL) return { re: angle.sin / denominator, im: -Math.sinh(2 * z.im) / denominator };
  const tangent = tan(z);
  return tangent === null ? { re: 0, im: 0 } : divide(ONE, tangent);
}

/** −i·z, exactly. */
const timesMinusI = (z: Complex): Complex => ({ re: z.im, im: -z.re });

/** tanh z = −i·tan(iz), as tan(iz) = i·tanh z; tan's limits and accuracy carry over with the parts swapped. */
export function tanh(z: Complex): Complex | null {
  const value = tan(timesI(z));
  return value === null ? null : timesMinusI(value);
}

/** coth z = i·cot(iz), as cot(iz) = −i·coth z. */
export function coth(z: Complex): Complex | null {
  const value = cot(timesI(z));
  return value === null ? null : timesI(value);
}

/** A finite complex number, or null for one that overflowed. */
export const finiteOrNull = (z: Complex | null): Complex | null => (z !== null && finite(z) ? z : null);
