/**
 * A scipy.stats continuous family as its `_pdf`, `_cdf`, `_sf` and `_ppf` see it: functions of the
 * standardised y = (x − loc) / scale and the shape, with the support those hold on. scipy answers
 * outside the support itself (density 0, CDF 0 or 1), and so does distribution-value-math.ts.
 */

export interface StandardFamily {
  /** The shape's name in scipy's tuple, or null for a location-scale family. */
  shape: string | null;
  /** Whether DIST.FIT fits loc when none is given; the others hold it at 0. */
  fitsLoc: boolean;
  /** The standardised support [lower, upper], ends included. */
  support: (shape: number) => readonly [number, number];
  logDensity: (y: number, shape: number) => number;
  cdf: (y: number, shape: number) => number;
  sf: (y: number, shape: number) => number;
  ppf: (q: number, shape: number) => number;
}

/** The whole line, the support of most location-scale families. */
export const WHOLE_LINE = (): readonly [number, number] => [-Infinity, Infinity];
/** [0, ∞), the support of the positive families. */
export const HALF_LINE = (): readonly [number, number] => [0, Infinity];
