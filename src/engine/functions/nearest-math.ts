/**
 * The great-circle distance on a sphere (scikit-learn's haversine_distances, on [latitude, longitude] in
 * degrees) and the k nearest points to a query by any distance, ties broken by the lower index as scipy's
 * KDTree.query returns them.
 */

import type { Distance } from "./distance-metrics-math";

/** The IUGG mean Earth radius, R1 = (2a + b)/3 of WGS84, which scikit-learn's documentation pairs with haversine. */
export const MEAN_EARTH_RADIUS_KM = 6371.0088;

const DEGREE = Math.PI / 180;

/** The central angle in radians between two [latitude, longitude] points in degrees. */
export function haversineAngle(lat1: number, lon1: number, lat2: number, lon2: number): number {
  // Radians first, then differences, in scikit-learn's order: near antipodes asin magnifies any other rounding.
  const [phi1, lambda1, phi2, lambda2] = [lat1 * DEGREE, lon1 * DEGREE, lat2 * DEGREE, lon2 * DEGREE];
  const sinLat = Math.sin(0.5 * (phi1 - phi2));
  const sinLon = Math.sin(0.5 * (lambda1 - lambda2));
  return 2 * Math.asin(Math.sqrt(sinLat * sinLat + Math.cos(phi1) * Math.cos(phi2) * sinLon * sinLon));
}

/** The haversine distance in km between two [latitude, longitude] rows. */
export const haversineKm: Distance = (u, v) => MEAN_EARTH_RADIUS_KM * haversineAngle(u[0] ?? 0, u[1] ?? 0, v[0] ?? 0, v[1] ?? 0);

export interface Neighbours {
  /** Positions in `points`, nearest first. */
  indices: number[];
  distances: number[];
}

/** The k points nearest to `query`, nearest first and the lower index first among equals. */
export function nearestTo(points: readonly (readonly number[])[], query: readonly number[], k: number, distance: Distance): Neighbours {
  const ranked = points.map((point, index) => ({ index, distance: distance(point, query) })).sort((p, q) => p.distance - q.distance || p.index - q.index);
  const nearest = ranked.slice(0, k);
  return { indices: nearest.map((entry) => entry.index), distances: nearest.map((entry) => entry.distance) };
}
