/**
 * When the incomplete beta past its turning point is taken as 1 − (a power series for the other side). There the
 * continued fraction for I_(1−x)(b, a) loses digits as x nears 1 with a large shape, while the series' terms are all
 * positive. Below the turning point the answer is the fraction's own, with no subtraction, and the fraction formed
 * from 1 − x keeps its digits there; 1 − (the series) would cancel as the answer shrinks.
 */

const SERIES_SHAPE = 1e4;
// The series converges once its index passes (a + b)(1 − x); the reach bounds the terms it needs.
const SERIES_REACH = 8;

/** Whether I_x(a, b) is taken as 1 − I_(1−x)(b, a) by the power series, given 1 − x and the side of the turn. */
export function takesPowerSeries(complement: number, a: number, b: number, belowTurn: boolean): boolean {
  return !belowTurn && Math.max(a, b) >= SERIES_SHAPE && complement * (a + b) <= SERIES_REACH;
}
