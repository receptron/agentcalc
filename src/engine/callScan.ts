/**
 * Progress of the evaluator's scan for calls in a formula.
 *
 * Each step either reads one character, skips a string literal, or writes a call as its answer and
 * resumes after it, so the text still to read always shrinks and the scan ends without a step count.
 * A fixed count left any call starting past it unevaluated, read later as an unknown name (#NAME?).
 */

/** The formula as rewritten so far and the index the scan has read up to. */
export interface ScanPoint {
  text: string;
  at: number;
}

/** How much of the formula the scan has yet to read. */
export const unreadLength = (point: ScanPoint): number => Math.max(0, point.text.length - point.at);

/** `point`, once it has less left to read than `last`; a step that read nothing would never end. */
export function advancedScan(last: ScanPoint | undefined, point: ScanPoint): ScanPoint {
  if (last !== undefined && unreadLength(point) >= unreadLength(last)) {
    throw new Error(`Call scan made no progress at ${point.at} of ${point.text.length}`);
  }
  return point;
}
