/**
 * Which side of its turning point I_x(a, b) is taken from. Below it the continued fraction for I_x(a, b) converges;
 * past it the incomplete beta is taken as 1 − I_(1−x)(b, a), whose fraction converges there instead.
 */

/** (a + 1) / (a + b + 2), where the fraction switches sides; for shapes whose sum is past the largest
 *  number, as 1 / (1 + (b + 1)/(a + 1)), which does not overflow. */
export function turningPoint(a: number, b: number): number {
  const total = a + b + 2;
  return Number.isFinite(total) ? (a + 1) / total : 1 / (1 + (b + 1) / (a + 1));
}

const HALF = 0.5;

/** Whether x is below the turning point of I_x(a, b), given x and 1 − x as the caller holds them. Near 1 both x and
 *  the turning point keep only their distance from 1 to an ulp of 1, and x may round to 1 itself; the complement and
 *  (b + 1) / (a + b + 2) keep it to their own ulps, so above ½ the side is read from them. */
export function isBelowTurningPoint(x: number, complement: number, a: number, b: number): boolean {
  if (x > HALF) return complement > turningPoint(b, a);
  return x < turningPoint(a, b);
}
