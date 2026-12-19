/**
 * A scipy.stats continuous family as its `_pdf`, `_cdf`, `_sf` and `_ppf` see it: functions of the
 * standardised y = (x − loc) / scale and the shape, with the support those hold on. scipy answers
 * outside the support itself (density 0, CDF 0 or 1), and so does distribution-value-math.ts.
 */

/** A family's shape parameters, in scipy's order. */
export type Shapes = readonly number[];

export interface StandardFamily {
  /** The shapes' names in scipy's tuple, before loc and scale; none for a location-scale family. */
  shapes: readonly string[];
  /** Whether DIST.FIT fits loc when none is given; the others hold it at 0. */
  fitsLoc: boolean;
  /** scipy's `_argcheck`; left out, every shape must be positive and finite. */
  validShapes?: (shapes: Shapes) => boolean;
  /** The standardised support [lower, upper], ends included. */
  support: (shapes: Shapes) => readonly [number, number];
  logDensity: (y: number, shapes: Shapes) => number;
  /** logDensity with the work that depends on the shapes alone done once, for a sample's many y. */
  logDensityFor?: (shapes: Shapes) => (y: number) => number;
  cdf: (y: number, shapes: Shapes) => number;
  sf: (y: number, shapes: Shapes) => number;
  ppf: (q: number, shapes: Shapes) => number;
  /** scale · ppf(q) for 0 < q < 1, where ppf(q) is past the largest double but the product need not be. */
  scaledPpf?: (q: number, shapes: Shapes, scale: number) => number;
}

/** The whole line, the support of most location-scale families. */
export const WHOLE_LINE = (): readonly [number, number] => [-Infinity, Infinity];
/** [0, ∞), the support of the positive families. */
export const HALF_LINE = (): readonly [number, number] => [0, Infinity];
