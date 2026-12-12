/**
 * The Delaunay triangulation of points in the plane, which GRIDDATA's "linear" and "cubic" interpolate on
 * as scipy's Delaunay (Qhull) triangulates them. Points are added in order of x (then y), each joined to
 * the edges of the hull it sees, and edges are then flipped until no point lies inside the circle through
 * a triangle (Lawson). Where four or more points lie on one circle the triangulation is not unique, and
 * Qhull may pick another. Repeated points, fewer than three, or all on one line have none (null).
 * Pure.
 */

export type Point = readonly [number, number];
export type Triangle = [number, number, number];

export interface Triangulation {
  points: readonly Point[];
  /** Each triangle's three point indices, counter-clockwise. */
  triangles: Triangle[];
  /** For each triangle, the triangle across the edge opposite each of its vertices, or -1 on the hull. */
  neighbours: number[][];
}

const xOf = (point: Point | undefined): number => point?.[0] ?? 0;
const yOf = (point: Point | undefined): number => point?.[1] ?? 0;

/** Twice the signed area of (a, b, c): positive when c lies left of a → b. */
export const orientation = (a: Point | undefined, b: Point | undefined, c: Point | undefined): number =>
  (xOf(b) - xOf(a)) * (yOf(c) - yOf(a)) - (yOf(b) - yOf(a)) * (xOf(c) - xOf(a));

/** Positive when d lies inside the circle through the counter-clockwise a, b and c. */
function inCircle(a: Point | undefined, b: Point | undefined, c: Point | undefined, d: Point | undefined): number {
  const rows = [a, b, c].map((p) => [xOf(p) - xOf(d), yOf(p) - yOf(d)]);
  const [[ax = 0, ay = 0] = [], [bx = 0, by = 0] = [], [cx = 0, cy = 0] = []] = rows;
  const [la, lb, lc] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy];
  return la * (bx * cy - cx * by) - lb * (ax * cy - cx * ay) + lc * (ax * by - bx * ay);
}

const edgeKey = (u: number, v: number): string => (u < v ? `${u},${v}` : `${v},${u}`);

/** The indices in x's order, y breaking ties; null when two points are the same. */
function sweepOrder(points: readonly Point[]): number[] | null {
  const order = points.map((_, i) => i).toSorted((i, j) => xOf(points[i]) - xOf(points[j]) || yOf(points[i]) - yOf(points[j]));
  const repeated = order.some(
    (index, rank) => rank > 0 && xOf(points[index]) === xOf(points[order[rank - 1] ?? 0]) && yOf(points[index]) === yOf(points[order[rank - 1] ?? 0]),
  );
  return repeated ? null : order;
}

interface Sweep {
  triangles: Triangle[];
  /** The hull, counter-clockwise. */
  hull: number[];
}

/** The fan from the first point off the line of those before it to each piece of that line. */
function startingFan(points: readonly Point[], order: readonly number[], apexRank: number): Sweep {
  const line = order.slice(0, apexRank);
  const apex = order[apexRank] ?? 0;
  const leftOfLine = orientation(points[line[0] ?? 0], points[line.at(-1) ?? 0], points[apex]) > 0;
  const triangles = line.slice(1).map((v, i): Triangle => (leftOfLine ? [line[i] ?? 0, v, apex] : [v, line[i] ?? 0, apex]));
  return { triangles, hull: leftOfLine ? [...line, apex] : [...line.toReversed(), apex] };
}

/** The sweep with point p joined to every hull edge it sees (strictly from outside), and the hull updated; its triangles grow in place. */
function joined(points: readonly Point[], { triangles, hull }: Sweep, p: number): Sweep {
  const m = hull.length;
  const sees = (i: number): boolean => orientation(points[hull[i % m] ?? 0], points[hull[(i + 1) % m] ?? 0], points[p]) < 0;
  const start = hull.findIndex((_, i) => sees(i) && !sees(i + m - 1));
  const rotated = [...hull.slice(start), ...hull.slice(0, start)];
  const count = rotated.findIndex((_, i) => !sees(start + i));
  const added = rotated.slice(0, count).map((u, i): Triangle => [rotated[i + 1] ?? 0, u, p]);
  triangles.push(...added);
  return { triangles, hull: [rotated[0] ?? 0, p, ...rotated.slice(count)] };
}

/** A triangulation of the points (not yet Delaunay), or null when they have none. */
function sweptTriangles(points: readonly Point[]): Triangle[] | null {
  const order = sweepOrder(points);
  if (order === null || order.length < 3) return null;
  const apexRank = order.findIndex((index, rank) => rank >= 2 && orientation(points[order[0] ?? 0], points[order[1] ?? 0], points[index]) !== 0);
  if (apexRank < 0) return null;
  return order.slice(apexRank + 1).reduce((sweep, p) => joined(points, sweep, p), startingFan(points, order, apexRank)).triangles;
}

/** Each edge's triangles (one on the hull, two inside). */
function edgeTriangles(triangles: readonly Triangle[]): Map<string, number[]> {
  const edges = new Map<string, number[]>();
  triangles.forEach(([a, b, c], t) => [edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)].forEach((key) => edges.set(key, [...(edges.get(key) ?? []), t])));
  return edges;
}

/** The triangle's vertices turned so that u → v is its first edge, or null when it has no such edge. */
function turnedTo(triangle: Triangle, u: number, v: number): Triangle | null {
  const k = triangle.findIndex((vertex, i) => vertex === u && triangle[(i + 1) % 3] === v);
  return k < 0 ? null : [u, v, triangle[(k + 2) % 3] ?? 0];
}

interface FlipState {
  triangles: Triangle[];
  edges: Map<string, number[]>;
  pending: [number, number][];
}

/** Replaces triangle t's entry for the edge (u, v) by `replacement` in the edge map. */
function moveEdge(edges: Map<string, number[]>, u: number, v: number, from: number, to: number): void {
  edges.set(
    edgeKey(u, v),
    (edges.get(edgeKey(u, v)) ?? []).map((t) => (t === from ? to : t)),
  );
}

/** Flips the edge (u, v) when the far point of one triangle lies inside the other's circle. */
function flipIfIllegal(points: readonly Point[], state: FlipState, [u, v]: [number, number]): void {
  const [t1, t2] = state.edges.get(edgeKey(u, v)) ?? [];
  if (t1 === undefined || t2 === undefined) return;
  const first = turnedTo(state.triangles[t1] ?? [0, 0, 0], u, v) ?? turnedTo(state.triangles[t1] ?? [0, 0, 0], v, u);
  if (first === null) return;
  const [a, b, c] = first;
  const second = turnedTo(state.triangles[t2] ?? [0, 0, 0], b, a);
  if (second === null || !(inCircle(points[a], points[b], points[c], points[second[2]]) > 0)) return;
  const d = second[2];
  [state.triangles[t1], state.triangles[t2]] = [
    [a, d, c],
    [d, b, c],
  ];
  state.edges.delete(edgeKey(a, b));
  state.edges.set(edgeKey(c, d), [t1, t2]);
  moveEdge(state.edges, b, c, t1, t2);
  moveEdge(state.edges, a, d, t2, t1);
  state.pending.push([a, d], [d, b], [b, c], [c, a]);
}

// A bound on flips, against cycling where rounding makes a circle test disagree with itself.
const FLIPS_PER_EDGE = 64;

/** Lawson's flips until every inside edge is locally Delaunay. */
function delaunayFlipped(points: readonly Point[], triangles: Triangle[]): Triangle[] {
  const edges = edgeTriangles(triangles);
  const pending = [...edges.keys()].map((key): [number, number] => {
    const [u = 0, v = 0] = key.split(",").map(Number);
    return [u, v];
  });
  const state: FlipState = { triangles, edges, pending };
  const budget = FLIPS_PER_EDGE * (pending.length + 1);
  for (let step = 0; step < budget && state.pending.length > 0; step++) flipIfIllegal(points, state, state.pending.pop() ?? [0, 0]);
  return state.triangles;
}

/** Each triangle's neighbour across the edge opposite each vertex, -1 where the edge is on the hull. */
function neighboursOf(triangles: readonly Triangle[]): number[][] {
  const edges = edgeTriangles(triangles);
  return triangles.map((triangle, t) =>
    triangle.map((_, k) => {
      const [u = 0, v = 0] = [triangle[(k + 1) % 3], triangle[(k + 2) % 3]];
      return (edges.get(edgeKey(u, v)) ?? []).find((other) => other !== t) ?? -1;
    }),
  );
}

/** The Delaunay triangulation of the points, or null when they have none. */
export function delaunay(points: readonly Point[]): Triangulation | null {
  const swept = sweptTriangles(points);
  if (swept === null) return null;
  const triangles = delaunayFlipped(points, swept);
  return { points, triangles, neighbours: neighboursOf(triangles) };
}

/** Each point's neighbours along the triangulation's edges, in rising order. */
export function vertexNeighbours({ points, triangles }: Triangulation): number[][] {
  const sets = points.map(() => new Set<number>());
  triangles.forEach((triangle) => triangle.forEach((u, k) => [triangle[(k + 1) % 3] ?? 0, triangle[(k + 2) % 3] ?? 0].forEach((v) => sets[u]?.add(v))));
  return sets.map((set) => [...set].toSorted((a, b) => a - b));
}

// Qhull's tolerance on barycentric coordinates when it finds the triangle holding a point (100ε).
const BARYCENTRIC_TOLERANCE = 100 * Number.EPSILON;

/** The barycentric coordinates of p in the triangle. */
export function barycentric(points: readonly Point[], [a, b, c]: Triangle, p: Point): [number, number, number] {
  const [pa, pb, pc] = [points[a], points[b], points[c]];
  const area = orientation(pa, pb, pc);
  const first = orientation(p, pb, pc) / area;
  const second = orientation(pa, p, pc) / area;
  return [first, second, 1 - first - second];
}

/** The first triangle holding p (within Qhull's tolerance) and p's coordinates in it, or null outside the hull. */
export function locate(triangulation: Triangulation, p: Point): { triangle: number; weights: [number, number, number] } | null {
  const { points, triangles } = triangulation;
  const index = triangles.findIndex((triangle) => barycentric(points, triangle, p).every((weight) => weight >= -BARYCENTRIC_TOLERANCE));
  const triangle = triangles[index];
  return triangle === undefined ? null : { triangle: index, weights: barycentric(points, triangle, p) };
}
