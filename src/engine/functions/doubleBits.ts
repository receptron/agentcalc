/** The binary layout of a double. Pure. */

const FLOAT64_BYTES = 8;
const MANTISSA_BITS = 52n;
const EXPONENT_MASK = 0x7ffn;
// A double is its 53-bit integer significand times 2^(biased exponent − 1075); a subnormal's biased exponent counts as 1.
const SIGNIFICAND_OFFSET = 1075;
const view = new DataView(new ArrayBuffer(FLOAT64_BYTES));

/** The exponent of the lowest set bit of a finite nonzero double: it is a whole multiple of 2 to that power. */
export function finestBinaryPlace(value: number): number {
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const biased = (bits >> MANTISSA_BITS) & EXPONENT_MASK;
  const fraction = bits & ((1n << MANTISSA_BITS) - 1n);
  const significand = biased === 0n ? fraction : fraction | (1n << MANTISSA_BITS);
  const lowestBit = significand & -significand;
  return Math.max(Number(biased), 1) - SIGNIFICAND_OFFSET + lowestBit.toString(2).length - 1;
}
