// How many representable doubles apart two numbers are, counted on the doubles' own spacing.

const SIGN_CLEARED = 0x7fffffffffffffffn;

/** A double's place in the ordered line of doubles: −0 and +0 share 0, negatives count down from it. */
function orderedBits(value: number): bigint {
  const bits = new BigInt64Array(new Float64Array([value]).buffer)[0] ?? 0n;
  return bits < 0n ? -(bits & SIGN_CLEARED) : bits;
}

/** The count of representable steps from one double to the other; Infinity where either is NaN. */
export function doubleStepsBetween(from: number, to: number): number {
  if (Number.isNaN(from) || Number.isNaN(to)) return Number.POSITIVE_INFINITY;
  const steps = orderedBits(to) - orderedBits(from);
  return Number(steps < 0n ? -steps : steps);
}
