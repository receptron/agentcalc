/**
 * The geometry functions' answers over tables of points: a polygon read from its rows, the units and models
 * of GEODIST, and NEAREST's rows of indices and distances. The geometry itself lives in plane-geometry-math.ts,
 * geodesic-inverse-math.ts and nearest-math.ts.
 */

import type { CellArray } from "../types";
import { CALC_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { MILE_M, NAUTICAL_MILE_M } from "../unitTable";
import { alignedRows, type CompleteRows } from "./completeRows";
import type { Point } from "./delaunay-math";
import { distanceOf, EUCLIDEAN, MAX_DISTANCE_PAIRS, type Distance } from "./distance-metrics-math";
import { geodesicDistance } from "./geodesic-inverse-math";
import { MIN_POLYGON_VERTICES, convexHull, pointInPolygon } from "./plane-geometry-math";
import { haversineAngle, haversineKm, MEAN_EARTH_RADIUS_KM, nearestTo } from "./nearest-math";

const METRES_PER_KM = 1000;
const PLANE_WIDTH = 2;
const LATITUDE_LIMIT = 90;

export const DISTANCE_UNITS = ["km", "m", "mi", "nmi"] as const;
export type DistanceUnit = (typeof DISTANCE_UNITS)[number];
export const EARTH_MODELS = ["wgs84", "sphere"] as const;
export type EarthModel = (typeof EARTH_MODELS)[number];
export const NEAREST_METRICS = ["euclidean", "haversine"] as const;
export type NearestMetric = (typeof NEAREST_METRICS)[number];

const METRES_PER_UNIT: Record<DistanceUnit, number> = { km: METRES_PER_KM, m: 1, mi: MILE_M, nmi: NAUTICAL_MILE_M };

/** GEODIST: the distance between two points in degrees, in `unit`; a latitude outside [−90, 90] is #NUM!. */
export function geoDistance(from: Point, to: Point, unit: DistanceUnit, model: EarthModel): number | SpreadsheetError {
  if (!(Math.abs(from[0]) <= LATITUDE_LIMIT && Math.abs(to[0]) <= LATITUDE_LIMIT)) return NUM_ERROR;
  const metres =
    model === "wgs84"
      ? geodesicDistance(from[0], from[1], to[0], to[1])
      : MEAN_EARTH_RADIUS_KM * METRES_PER_KM * haversineAngle(from[0], from[1], to[0], to[1]);
  return Number.isFinite(metres) ? metres / METRES_PER_UNIT[unit] : NUM_ERROR;
}

const asPoints = (rows: readonly number[][]): Point[] => rows.map(([x = 0, y = 0]) => [x, y]);

/** A polygon's vertices: every row two numbers (#VALUE! otherwise), at least three of them (#NUM! otherwise). */
export function polygonOf(table: CompleteRows): Point[] | SpreadsheetError {
  if (table.width !== PLANE_WIDTH || table.rows.length !== table.height) return VALUE_ERROR;
  return table.rows.length < MIN_POLYGON_VERTICES ? NUM_ERROR : asPoints(table.rows);
}

/** POINT.IN.POLYGON: one TRUE or FALSE per row of `points`; a row that is not two numbers answers blank. */
export function containmentColumn(polygon: readonly Point[], points: CompleteRows, boundary: boolean): CellArray | SpreadsheetError {
  if (points.width !== PLANE_WIDTH) return VALUE_ERROR;
  const answers = asPoints(points.rows).map((point) => [pointInPolygon(polygon, point, boundary)]);
  return alignedRows(answers, points, 1);
}

/** CONVEXHULL: the hull's points counter-clockwise; #NUM! when the points span no area. */
export function hullTable(points: CompleteRows): CellArray | SpreadsheetError {
  if (points.width !== PLANE_WIDTH) return VALUE_ERROR;
  const hull = convexHull(asPoints(points.rows));
  return hull === null ? NUM_ERROR : hull.map((index) => points.rows[index] ?? []);
}

const distanceFor = (metric: NearestMetric): Distance => (metric === "haversine" ? haversineKm : distanceOf(EUCLIDEAN));

/** NEAREST: for each query row, the k nearest points' row numbers in the points table, then their distances. */
export function nearestTable(points: CompleteRows, queries: CompleteRows, k: number, metric: NearestMetric): CellArray | SpreadsheetError {
  if (points.width !== queries.width || (metric === "haversine" && points.width !== PLANE_WIDTH)) return VALUE_ERROR;
  if (points.rows.length === 0) return CALC_ERROR;
  if (!(k >= 1 && k <= points.rows.length) || points.rows.length * queries.rows.length > MAX_DISTANCE_PAIRS) return NUM_ERROR;
  const distance = distanceFor(metric);
  const answers = queries.rows.map((query) => {
    const { indices, distances } = nearestTo(points.rows, query, k, distance);
    return [...indices.map((index) => (points.kept[index] ?? 0) + 1), ...distances];
  });
  return alignedRows(answers, queries, 2 * k);
}
