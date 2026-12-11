/**
 * When TABLE.COMPARE counts a value as unchanged: the same cell exactly, or, with a tolerance, two numbers that
 * numpy's isclose(old, new, rtol, atol) calls close, |old - new| <= atol + rtol * |new|. Text, logicals and blanks
 * are never close to anything but themselves. Pure.
 */

import type { CellValue } from "../types";
import { exactIdentity } from "./table-reshape-math";

/** numpy's atol and rtol; null compares exactly. */
export interface Tolerance {
  absolute: number;
  relative: number;
}

/** Whether two cells are equal for compare: the same type and value, blank equal to blank. */
export const sameCell = (a: CellValue, b: CellValue): boolean => exactIdentity(a) === exactIdentity(b);

/** Whether `old` and `next` count as the same value: equal, or two numbers within `tolerance` of each other. */
export function unchanged(old: CellValue, next: CellValue, tolerance: Tolerance | null): boolean {
  if (sameCell(old, next)) return true;
  if (tolerance === null || typeof old !== "number" || typeof next !== "number") return false;
  // numpy calls a value close to a non-finite new one only when it is that value, which the exact test answered.
  if (!Number.isFinite(next)) return false;
  return Math.abs(old - next) <= tolerance.absolute + tolerance.relative * Math.abs(next);
}
