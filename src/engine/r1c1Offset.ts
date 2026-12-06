/**
 * Where a relative R1C1 part (`R[-1]`, `C[2]`) lands on Excel's grid. Past an edge Excel wraps it
 * to the other side (`R[-1]` in row 1 is row 1048576), as its saved answers show. Pure.
 */

/** The 0-based index `offset` reaches from `current` on an axis `axisLength` long, wrapped round its
 *  ends; null (#REF!) for an offset as long as the axis or longer, or a start off the axis. */
export function wrappedR1C1Index(current: number, offset: number, axisLength: number): number | null {
  const startsOnAxis = Number.isInteger(current) && current >= 0 && current < axisLength;
  if (!startsOnAxis || !Number.isInteger(offset) || Math.abs(offset) >= axisLength) return null;
  return (((current + offset) % axisLength) + axisLength) % axisLength;
}
