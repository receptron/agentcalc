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

/** Whether x is below the turning point of I_x(a, b), given x and 1 − x as the caller holds them. An x rounded to 1
 *  has lost its distance from 1, which its complement still carries, so the side is then read from the complement. */
export function isBelowTurningPoint(x: number, complement: number, a: number, b: number): boolean {
  if (x === 1) return complement > turningPoint(b, a);
  return x < turningPoint(a, b);
}
