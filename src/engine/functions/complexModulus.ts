/**
 * Where Excel's IM* functions refuse a complex number for its size. IMLN, IMSQRT and IMPOWER form
 * |z|² as x·x + y·y, each square flushed to 0 when subnormal as Excel's multiply does: past the
 * largest number the sum is #NUM! (`IMLN("1E+200+1E+200i")`), and a sum of 0 is a zero modulus
 * (`IMSQRT("1e-160+1e-160i")` is 0). The trigonometric ones take sin and cos of a part only below
 * the limit SIN and COS keep (`IMSIN("1e10+1i")` is #NUM!). Pure.
 */

import { flushedSubnormal } from "../subnormalFlush";
import type { Complex } from "./complexNumber";
import { CIRCULAR_ARGUMENT_LIMIT } from "./trigonometry-math";

/** What Excel's squared modulus makes of z: past the largest number, 0, or a positive number. */
export type SquaredModulus = "overflow" | "vanished" | "finite";

/** x·x + y·y with each square flushed to 0 when subnormal, as Excel forms it. */
const flushedSquareSum = (z: Complex): number => flushedSubnormal(z.re * z.re) + flushedSubnormal(z.im * z.im);

/** How Excel's squared modulus of z comes out. */
export function squaredModulusOf(z: Complex): SquaredModulus {
  const sum = flushedSquareSum(z);
  if (!Number.isFinite(sum)) return "overflow";
  return sum === 0 ? "vanished" : "finite";
}

/** The squared modulus as IMLN and IMPOWER read it: a pure real or pure imaginary number's is its one
 *  part's size, never formed, so `IMLN("1E+300i")` answers where `IMSQRT("1E+300i")` does not. */
export function shortcutSquaredModulusOf(z: Complex): SquaredModulus {
  if (z.re === 0 && z.im === 0) return "vanished";
  return z.re === 0 || z.im === 0 ? "finite" : squaredModulusOf(z);
}

/** Whether sin and cos are taken of `part`: below 2^27 in size, as SIN and COS take it. */
export const isCircularPart = (part: number): boolean => Math.abs(part) < CIRCULAR_ARGUMENT_LIMIT;
