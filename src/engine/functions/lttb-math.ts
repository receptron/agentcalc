/**
 * Largest-Triangle-Three-Buckets downsampling (Steinarsson 2013), as DuckDB's `lttb` aggregate keeps points: the first
 * and last always, and from each of n − 2 equal buckets between them the point forming the largest triangle with the
 * point kept before it and the next bucket's average.
 */

export interface Point {
  x: number;
  y: number;
}

/** The average point of `points` from `start` up to, not including, `end`. */
function averageOf(points: readonly Point[], start: number, end: number): Point {
  const bucket = points.slice(start, end);
  const sum = bucket.reduce((total, point) => ({ x: total.x + point.x, y: total.y + point.y }), { x: 0, y: 0 });
  return { x: sum.x / bucket.length, y: sum.y / bucket.length };
}

/** Twice the area of the triangle `a`, `b`, `c`. */
const doubledArea = (a: Point, b: Point, c: Point): number => Math.abs((a.x - c.x) * (b.y - a.y) - (a.x - b.x) * (c.y - a.y));

/** The point of the bucket from `start` to `end` forming the largest triangle with `kept` and `next`; the first on a tie. */
function largestFrom(points: readonly Point[], start: number, end: number, kept: Point, next: Point): Point {
  const candidates = points.slice(start, end);
  const areas = candidates.map((point) => doubledArea(kept, point, next));
  const best = areas.reduce((bestAt, area, at) => (area > (areas[bestAt] ?? Number.NEGATIVE_INFINITY) ? at : bestAt), 0);
  return candidates[best] ?? kept;
}

/** At most `count` (2 or more) of `points`, ordered by x, chosen by LTTB; every point when there are no more than that. */
export function lttb(points: readonly Point[], count: number): Point[] {
  const [first, last] = [points[0], points.at(-1)];
  if (points.length <= count || first === undefined || last === undefined) return [...points];
  const every = (points.length - 2) / (count - 2);
  const edge = (bucket: number): number => Math.floor(bucket * every) + 1;
  const middle = Array.from({ length: count - 2 }).reduce<Point[]>(
    (kept, _, bucket) => {
      const next = averageOf(points, edge(bucket + 1), Math.min(edge(bucket + 2), points.length));
      return [...kept, largestFrom(points, edge(bucket), edge(bucket + 1), kept.at(-1) ?? first, next)];
    },
    [first],
  );
  return [...middle, last];
}
