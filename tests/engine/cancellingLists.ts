// Generated value lists for the cancellation snap: huge, tiny and ordinary values, nudged by a few
// ulps, often followed by the negation of one of them so the final addition cancels. With the snap
// rule written apart from src/engine/cancellationSnap.ts (the ulp found by log2, not by the bits).

import { pick, type Random } from "./seededRandom.ts";

const MAGNITUDES = [1e16, 2 ** 53, 1e15, 1, 0.1, 0.5, 1.3, 100, 1e308, 9e307, 1e-15, 2 ** -50, 1e-300, Number.MIN_VALUE, 2.5e-308, 3, 6.046, 0];
const NUDGES = [0, 2 ** -52, 7 * 2 ** -52, 8 * 2 ** -52, 1e-15, 0.3, 2, 14, 16];
const TRAILERS = [0.3, 1.3, 2, 1e-15, 0];
const MAX_LENGTH = 6;
const NUDGED_SHARE = 0.4;
const CANCELLED_SHARE = 0.6;
const TRAILED_SHARE = 0.3;
const SNAP_ULPS = 8;
const MANTISSA_BITS = 52;
const SMALLEST_NORMAL_EXPONENT = -1022;

const chance = (random: Random, share: number): boolean => random() < share;

function generatedValue(random: Random): number {
  const magnitude = pick(random, MAGNITUDES) * (chance(random, 1 / 2) ? -1 : 1);
  return chance(random, NUDGED_SHARE) ? magnitude * (1 + pick(random, NUDGES)) : magnitude;
}

/** A list of one to a few values, often ending with the negation of an earlier one or a small trailer. */
export function generatedValueList(random: Random): number[] {
  const values = Array.from({ length: 1 + Math.floor(random() * MAX_LENGTH) }, () => generatedValue(random));
  const cancelled = chance(random, CANCELLED_SHARE) ? [-pick(random, values)] : [];
  const trailer = chance(random, TRAILED_SHARE) ? [pick(random, TRAILERS)] : [];
  return [...values, ...cancelled, ...trailer];
}

export const plainSum = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

/** The gap to the next double in `value`'s binade (finite, not 0), found from its base-2 logarithm. */
function unitInLastPlace(value: number): number {
  const magnitude = Math.abs(value);
  const estimate = Math.floor(Math.log2(magnitude));
  const below = 2 ** estimate > magnitude ? estimate - 1 : estimate;
  const exponent = 2 ** (below + 1) <= magnitude ? below + 1 : below;
  return 2 ** (Math.max(exponent, SMALLEST_NORMAL_EXPONENT) - MANTISSA_BITS);
}

/** SUM's answer by Excel's rule: the plain sum, 0 when its final addition cancels under 8 ulps of the sum before it. */
export function independentlySnappedSum(values: readonly number[]): number {
  const before = plainSum(values.slice(0, -1));
  const sum = before + (values.at(-1) ?? 0);
  const cancels = before !== 0 && Number.isFinite(sum) && Math.abs(sum) < SNAP_ULPS * unitInLastPlace(before);
  return cancels || sum === 0 ? 0 : sum;
}
