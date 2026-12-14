/** A double's bit pattern as an unsigned integer, and back: for doubles at or above 0 the patterns run in the
 *  doubles' order, adjacent doubles a pattern apart, the even one ending in 0. Pure. */

const DOUBLE_BYTES = 8;

export function bitsOf(value: number): bigint {
  const view = new DataView(new ArrayBuffer(DOUBLE_BYTES));
  view.setFloat64(0, value);
  return view.getBigUint64(0);
}

export function fromBits(bits: bigint): number {
  const view = new DataView(new ArrayBuffer(DOUBLE_BYTES));
  view.setBigUint64(0, bits);
  return view.getFloat64(0);
}

export const isEvenDouble = (value: number): boolean => bitsOf(value) % 2n === 0n;
