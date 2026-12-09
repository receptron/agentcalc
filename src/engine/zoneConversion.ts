/**
 * A wall-clock date serial moved from one time zone to another, each zone given as the offset it
 * has at an instant (zoneOffsets.ts reads them from the runtime's time-zone database). A wall time
 * a zone skips (the hour lost when clocks go forward) is moved forward by the gap, and one it
 * repeats (the hour clocks go back over) is the earlier instant, as JavaScript's Temporal
 * (`disambiguation: "compatible"`) and java.time resolve them. Pure.
 */

/** Milliseconds a zone is ahead of UTC at a UTC instant in epoch milliseconds. */
export type OffsetAt = (utcMilliseconds: number) => number;

const MILLISECONDS_PER_DAY = 86_400_000;
// The serial of 1970-01-01, where epoch milliseconds count from.
const EPOCH_SERIAL = 25_569;

const toMilliseconds = (serial: number): number => Math.round((serial - EPOCH_SERIAL) * MILLISECONDS_PER_DAY);
const toSerial = (milliseconds: number): number => milliseconds / MILLISECONDS_PER_DAY + EPOCH_SERIAL;

/** The UTC instant a wall time in a zone is: of the offsets around it, the ones that hold there,
 *  the earlier instant where two do; where none does (a skipped time), the offset before the gap. */
export function wallToUtc(wallMilliseconds: number, offsetAt: OffsetAt): number {
  const before = offsetAt(wallMilliseconds - MILLISECONDS_PER_DAY);
  const after = offsetAt(wallMilliseconds + MILLISECONDS_PER_DAY);
  const holding = [wallMilliseconds - before, wallMilliseconds - after].filter((utc) => offsetAt(utc) === wallMilliseconds - utc);
  return holding.length === 0 ? wallMilliseconds - before : Math.min(...holding);
}

/** The wall time in a zone at a UTC instant. */
export const utcToWall = (utcMilliseconds: number, offsetAt: OffsetAt): number => utcMilliseconds + offsetAt(utcMilliseconds);

/** A wall-clock serial in the `from` zone as the wall-clock serial in the `to` zone. */
export const convertedSerial = (serial: number, from: OffsetAt, to: OffsetAt): number => toSerial(utcToWall(wallToUtc(toMilliseconds(serial), from), to));
