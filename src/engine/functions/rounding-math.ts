/**
 * CEILING.MATH, FLOOR.MATH, CEILING.PRECISE, FLOOR.PRECISE and ISO.CEILING, as Microsoft's pages
 * describe them: the significance's sign is ignored, and a significance of 0 gives 0. Pure: numbers in,
 * a number out.
 */

import { toMultiple } from "../math-ops";

/** `value` rounded to a multiple of `significance` (its sign ignored), up toward +∞ or down. */
const toMultipleAbsolute = (value: number, significance: number, direction: "up" | "down"): number => {
  const step = Math.abs(significance);
  if (step === 0) return 0;
  return toMultiple(value, step, direction === "up" ? Math.ceil : Math.floor);
};

/** CEILING.PRECISE and ISO.CEILING: up toward +∞, whatever the signs. */
export const ceilingPrecise = (value: number, significance: number): number => toMultipleAbsolute(value, significance, "up");

/** FLOOR.PRECISE: down toward −∞, whatever the signs. */
export const floorPrecise = (value: number, significance: number): number => toMultipleAbsolute(value, significance, "down");

/** CEILING.MATH: up, except that a negative number rounds away from zero when `mode` is not 0. */
export const ceilingMath = (value: number, significance: number, mode: number): number =>
  toMultipleAbsolute(value, significance, value < 0 && mode !== 0 ? "down" : "up");

/** FLOOR.MATH: down, except that a negative number rounds toward zero when `mode` is not 0. */
export const floorMath = (value: number, significance: number, mode: number): number =>
  toMultipleAbsolute(value, significance, value < 0 && mode !== 0 ? "up" : "down");
