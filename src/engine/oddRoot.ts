/**
 * Excel's real odd root of a negative base: `(-8)^(1/3)` is -2, where every other non-integer exponent
 * of a negative base has no real answer. Excel decides on the exponent's reciprocal read to 15
 * significant digits (`0.333333333333333` counts, `0.3333333333` does not) and raises the magnitude to
 * the exponent as written (formulon's recorded Mac Excel 365 answers).
 */

const SIGNIFICANT_DIGITS = 15;

/** Whether `exponent`'s reciprocal, read to 15 significant digits, is an odd integer. */
export function isOddRootExponent(exponent: number): boolean {
  const index = Number((1 / exponent).toPrecision(SIGNIFICANT_DIGITS));
  return Number.isInteger(index) && Math.abs(index % 2) === 1;
}

/** `base` (negative) to `exponent` as a real odd root, `-(|base|^exponent)`; null when it has none. */
export function oddRootPower(base: number, exponent: number): number | null {
  return isOddRootExponent(exponent) ? -Math.pow(-base, exponent) : null;
}
