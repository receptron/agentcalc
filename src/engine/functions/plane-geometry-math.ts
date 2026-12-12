/**
 * Plane geometry over points in rows: a polygon's area and centroid (shapely's Polygon.area and .centroid,
 * which GEOS computes as a fan of triangles from the first vertex), whether a point lies in it (shapely's
 * contains, or covers when the boundary counts), and the convex hull (scipy's ConvexHull vertices, counter-
 * clockwise). Coordinates are taken relative to the first vertex, as GEOS does, so far-off ones keep their digits.
 */

import { orientation, type Point } from "./delaunay-math";

/** A polygon needs three vertices; a repeated closing vertex is allowed and changes nothing. */
export const MIN_POLYGON_VERTICES = 3;

const shifted = (ring: readonly Point[]): Point[] => {
  const [x0 = 0, y0 = 0] = ring[0] ?? [];
  return ring.map(([x, y]) => [x - x0, y - y0]);
};

/** Each edge's cross product x_i·y_{i+1} − x_{i+1}·y_i, in coordinates relative to the first vertex. */
function fanTriangles(ring: readonly Point[]): { a: Point; b: Point; twiceArea: number }[] {
  const local = shifted(ring);
  return local.map((a, i) => {
    const b = local[(i + 1) % local.length] ?? a;
    return { a, b, twiceArea: a[0] * b[1] - b[0] * a[1] };
  });
}

/** The shoelace area, unsigned. */
export function polygonArea(ring: readonly Point[]): number {
  return Math.abs(fanTriangles(ring).reduce((sum, { twiceArea }) => sum + twiceArea, 0)) / 2;
}

/** The area-weighted centroid, or null for a polygon of no area. */
export function polygonCentroid(ring: readonly Point[]): Point | null {
  const triangles = fanTriangles(ring);
  const twiceArea = triangles.reduce((sum, triangle) => sum + triangle.twiceArea, 0);
  if (twiceArea === 0) return null;
  const sum = triangles.reduce(([x, y], { a, b, twiceArea: w }) => [x + (a[0] + b[0]) * w, y + (a[1] + b[1]) * w], [0, 0]);
  const [x0 = 0, y0 = 0] = ring[0] ?? [];
  return [x0 + sum[0] / (3 * twiceArea), y0 + sum[1] / (3 * twiceArea)];
}

const between = (value: number, end1: number, end2: number): boolean => Math.min(end1, end2) <= value && value <= Math.max(end1, end2);

const onSegment = (a: Point, b: Point, p: Point): boolean => orientation(a, b, p) === 0 && between(p[0], a[0], b[0]) && between(p[1], a[1], b[1]);

/** An edge the rightward ray from p crosses: upward with p strictly left of it, or downward with p strictly right. */
function crosses(a: Point, b: Point, p: Point): boolean {
  if (a[1] <= p[1] && p[1] < b[1]) return orientation(a, b, p) > 0;
  if (b[1] <= p[1] && p[1] < a[1]) return orientation(a, b, p) < 0;
  return false;
}

/** Inside the polygon by the even-odd rule; a point on an edge counts only when `boundary` is true. */
export function pointInPolygon(ring: readonly Point[], p: Point, boundary: boolean): boolean {
  const edges = ring.map((a, i): [Point, Point] => [a, ring[(i + 1) % ring.length] ?? a]);
  if (edges.some(([a, b]) => onSegment(a, b, p))) return boundary;
  return edges.filter(([a, b]) => crosses(a, b, p)).length % 2 === 1;
}

const turnsLeft = (points: readonly Point[], kept: readonly number[], index: number): boolean =>
  kept.length < 2 || orientation(points[kept.at(-2) ?? 0], points[kept.at(-1) ?? 0], points[index]) > 0;

/** One chain of Andrew's monotone chain: each point first pops the ones that would not turn strictly left. */
function chain(points: readonly Point[], order: readonly number[]): number[] {
  const kept: number[] = [];
  order.forEach((index) => {
    while (!turnsLeft(points, kept, index)) kept.pop();
    kept.push(index);
  });
  return kept;
}

/** The hull's vertex indices counter-clockwise from the lowest x (then y); points on an edge are left out. Null when the points span no area. */
export function convexHull(points: readonly Point[]): number[] | null {
  const order = points
    .map((_, index) => index)
    .sort((i, j) => (points[i]?.[0] ?? 0) - (points[j]?.[0] ?? 0) || (points[i]?.[1] ?? 0) - (points[j]?.[1] ?? 0) || i - j);
  const lower = chain(points, order);
  const upper = chain(points, order.toReversed());
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  return hull.length < MIN_POLYGON_VERTICES ? null : hull;
}
