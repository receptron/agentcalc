/**
 * The distance along the shortest path between two points of an ellipsoid of revolution: Karney's inverse
 * geodesic ("Algorithms for geodesics", 2013), transcribed from GeographicLib 2.1's geodesic.py (Charles
 * Karney, MIT licence) for the distance alone. Accurate to round-off on WGS84, antipodal points included.
 */

import { a1Minus1, a2Minus1, a3Coefficients, c1Series, c2Series, c3Coefficients, sinCosSeries } from "./geodesic-series-math";

/** The smallest angle kept apart from 0: the square root of the smallest normal double. */
export const TINY = Math.sqrt(2 ** -1022);
export const TOL0 = Number.EPSILON;
export const TOL2 = Math.sqrt(TOL0);

const WGS84_RADIUS_M = 6378137;
const WGS84_FLATTENING = 1 / 298.257223563;

export interface Ellipsoid {
  a: number;
  f: number;
  f1: number;
  ep2: number;
  n: number;
  b: number;
  etol2: number;
  a3: number[];
  c3: number[];
}

function ellipsoidOf(a: number, f: number): Ellipsoid {
  const f1 = 1 - f;
  const e2 = f * (2 - f);
  const n = f / (2 - f);
  const etol2 = (0.1 * TOL2) / Math.sqrt((Math.max(0.001, Math.abs(f)) * Math.min(1, 1 - f / 2)) / 2);
  return { a, f, f1, ep2: e2 / (f1 * f1), n, b: a * f1, etol2, a3: a3Coefficients(n), c3: c3Coefficients(n) };
}

export const WGS84 = ellipsoidOf(WGS84_RADIUS_M, WGS84_FLATTENING);

/** A point's reduced latitude β (sine and cosine) and the factor √(1 + e′² sin²β). */
export interface Parallel {
  sbet: number;
  cbet: number;
  dn: number;
}

/** σ's sine and cosine at both ends of the geodesic. */
export interface Sigmas {
  ssig1: number;
  csig1: number;
  ssig2: number;
  csig2: number;
}

/** _Lengths: the distance (over b) and the reduced length (over b) along σ12, as asked. */
export function lengths(eps: number, sig12: number, s: Sigmas, p1: Parallel, p2: Parallel): { distance: number; reduced: number } {
  const a1 = a1Minus1(eps);
  const c1 = c1Series(eps);
  const a2 = a2Minus1(eps);
  const c2 = c2Series(eps);
  const b1 = sinCosSeries(true, s.ssig2, s.csig2, c1) - sinCosSeries(true, s.ssig1, s.csig1, c1);
  const b2 = sinCosSeries(true, s.ssig2, s.csig2, c2) - sinCosSeries(true, s.ssig1, s.csig1, c2);
  const j12 = (a1 - a2) * sig12 + ((1 + a1) * b1 - (1 + a2) * b2);
  return { distance: (1 + a1) * (sig12 + b1), reduced: reducedLength(j12, s, p1, p2) };
}

const reducedLength = (j12: number, s: Sigmas, p1: Parallel, p2: Parallel): number =>
  p2.dn * (s.csig1 * s.ssig2) - p1.dn * (s.ssig1 * s.csig2) - s.csig1 * s.csig2 * j12;

/** _Lengths asked for the reduced length alone, which geodesic.py sums with C2's last term left as it is. */
export function reducedOnly(eps: number, sig12: number, s: Sigmas, p1: Parallel, p2: Parallel): number {
  const a1m1 = a1Minus1(eps);
  const a2m1 = a2Minus1(eps);
  const c1 = c1Series(eps);
  const c2 = c2Series(eps).map((value, l) => (l >= 1 && l < c1.length - 1 ? (1 + a1m1) * (c1[l] ?? 0) - (1 + a2m1) * value : value));
  const j12 = (a1m1 - a2m1) * sig12 + (sinCosSeries(true, s.ssig2, s.csig2, c2) - sinCosSeries(true, s.ssig1, s.csig1, c2));
  return reducedLength(j12, s, p1, p2);
}

/** The distance alone (over b). */
export function distanceOnly(eps: number, sig12: number, s: Sigmas): number {
  const c1 = c1Series(eps);
  return (1 + a1Minus1(eps)) * (sig12 + (sinCosSeries(true, s.ssig2, s.csig2, c1) - sinCosSeries(true, s.ssig1, s.csig1, c1)));
}
