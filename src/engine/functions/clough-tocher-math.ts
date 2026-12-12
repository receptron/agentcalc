/**
 * GRIDDATA's "cubic", as scipy's CloughTocher2DInterpolator answers it: a piecewise cubic, smooth across
 * the Delaunay triangles' edges, from the values at the points and gradients estimated there. The gradients
 * are scipy's `estimate_gradients_2d_global`: Gauss-Seidel sweeps in point order, each point's gradient
 * minimising the curvature of the cubic along its edges, until no gradient changes by more than 1e-6
 * (relative past 1) or 400 sweeps have run. Each triangle is split at its centroid into three cubic
 * Bézier patches whose cross-edge derivatives point at the neighbouring triangle's centroid, so the
 * interpolant does not depend on the axes' scale (scipy's choice, after Alfeld and Farin). Pure.
 */

import { barycentric, vertexNeighbours, type Point, type Triangle, type Triangulation } from "./delaunay-math";

// scipy's defaults for the gradient estimate.
const GRADIENT_TOLERANCE = 1e-6;
const GRADIENT_SWEEPS = 400;
const EDGE_QUADRATIC = 4;
const EDGE_LINEAR = 6;
const EDGE_CROSS = 2;
const THIRD = 3;
const HALF = 0.5;

type Gradient = [number, number];

const xOf = (point: Point | undefined): number => point?.[0] ?? 0;
const yOf = (point: Point | undefined): number => point?.[1] ?? 0;

/** One point's gradient minimising its edges' curvature with the other gradients held, and how far it moved. */
function relaxedGradient(
  t: Triangulation,
  values: readonly number[],
  gradients: readonly Gradient[],
  neighbours: readonly number[],
  i: number,
): { gradient: Gradient; change: number } {
  const sums = neighbours.reduce(
    ([q0, q1, q3, s0, s1], j) => {
      const [ex, ey] = [xOf(t.points[j]) - xOf(t.points[i]), yOf(t.points[j]) - yOf(t.points[i])];
      const cube = Math.sqrt(ex ** 2 + ey ** 2) ** 3;
      const [gx, gy] = gradients[j] ?? [0, 0];
      const pull = EDGE_LINEAR * ((values[i] ?? 0) - (values[j] ?? 0)) - EDGE_CROSS * (-ex * gx - ey * gy);
      return [
        q0 + (EDGE_QUADRATIC * ex * ex) / cube,
        q1 + (EDGE_QUADRATIC * ex * ey) / cube,
        q3 + (EDGE_QUADRATIC * ey * ey) / cube,
        s0 + (pull * ex) / cube,
        s1 + (pull * ey) / cube,
      ];
    },
    [0, 0, 0, 0, 0],
  );
  const [q0 = 0, q1 = 0, q3 = 0, s0 = 0, s1 = 0] = sums;
  const det = q0 * q3 - q1 * q1;
  const [r0, r1] = [(q3 * s0 - q1 * s1) / det, (-q1 * s0 + q0 * s1) / det];
  const [old0, old1] = gradients[i] ?? [0, 0];
  const change = Math.max(Math.abs(old0 + r0), Math.abs(old1 + r1)) / Math.max(1, Math.max(Math.abs(r0), Math.abs(r1)));
  return { gradient: [-r0, -r1], change };
}

/** scipy's global gradient estimate at each point (the last sweep's when 400 do not settle it). */
export function estimatedGradients(t: Triangulation, values: readonly number[]): Gradient[] {
  const neighbours = vertexNeighbours(t);
  const gradients: Gradient[] = t.points.map(() => [0, 0]);
  for (let sweep = 0; sweep < GRADIENT_SWEEPS; sweep++) {
    const largest = t.points.reduce((worst, _, i) => {
      const { gradient, change } = relaxedGradient(t, values, gradients, neighbours[i] ?? [], i);
      gradients[i] = gradient;
      return Math.max(worst, change);
    }, 0);
    if (largest < GRADIENT_TOLERANCE) break;
  }
  return gradients;
}

/** The centroid of a triangle. */
const centroid = (points: readonly Point[], [a, b, c]: Triangle): Point => [
  (xOf(points[a]) + xOf(points[b]) + xOf(points[c])) / THIRD,
  (yOf(points[a]) + yOf(points[b]) + yOf(points[c])) / THIRD,
];

/** The share g[k] of the edge opposite vertex k that the cross-edge direction takes, toward the neighbour's centroid. */
function crossShare(t: Triangulation, triangle: number, k: number): number {
  const own = t.triangles[triangle] ?? [0, 0, 0];
  const across = t.neighbours[triangle]?.[k] ?? -1;
  if (across < 0) return -HALF;
  const c = barycentric(t.points, own, centroid(t.points, t.triangles[across] ?? own));
  const [near, far] = [c[(k + 2) % THIRD] ?? 0, c[(k + 1) % THIRD] ?? 0];
  return (2 * near + far - 1) / (2 - THIRD * near - THIRD * far);
}

/** The control value beside a vertex along an edge: the vertex's value moved a third of the derivative along it. */
const control = (derivative: number, value: number): number => (derivative + THIRD * value) / THIRD;

/** The Bézier control values at the vertices and beside them along the edges, in scipy's order c3000, c2100, c2010,
 *  c0300, c1200, c0210, c0030, c1020, c0120. */
function edgeControls(t: Triangulation, [a, b, c]: Triangle, f: readonly number[], grad: readonly Gradient[]): number[] {
  const p = t.points;
  const edge = (from: number, to: number): Gradient => [xOf(p[to]) - xOf(p[from]), yOf(p[to]) - yOf(p[from])];
  const along = (vertex: number, [ex, ey]: Gradient, sign: number): number => sign * ((grad[vertex]?.[0] ?? 0) * ex + (grad[vertex]?.[1] ?? 0) * ey);
  const [e12, e23, e31] = [edge(a, b), edge(b, c), edge(c, a)];
  const [f1, f2, f3] = [f[a] ?? 0, f[b] ?? 0, f[c] ?? 0];
  return [
    f1,
    control(along(a, e12, 1), f1),
    control(along(a, e31, -1), f1),
    f2,
    control(along(b, e12, -1), f2),
    control(along(b, e23, 1), f2),
    f3,
    control(along(c, e31, 1), f3),
    control(along(c, e23, -1), f3),
  ];
}

/** The cubic patch's value at barycentric weights b, from scipy's `_clough_tocher_2d_single`. */
function patchValue(controls: readonly number[], g: readonly number[], b: readonly number[]): number {
  const [c3000 = 0, c2100 = 0, c2010 = 0, c0300 = 0, c1200 = 0, c0210 = 0, c0030 = 0, c1020 = 0, c0120 = 0] = controls;
  const [g0 = 0, g1 = 0, g2 = 0] = g;
  const c2001 = (c2100 + c2010 + c3000) / THIRD;
  const c0201 = (c1200 + c0300 + c0210) / THIRD;
  const c0021 = (c1020 + c0120 + c0030) / THIRD;
  const c0111 = (g0 * (-c0300 + 3 * c0210 - 3 * c0120 + c0030) + (-c0300 + 2 * c0210 - c0120 + c0021 + c0201)) / 2;
  const c1011 = (g1 * (-c0030 + 3 * c1020 - 3 * c2010 + c3000) + (-c0030 + 2 * c1020 - c2010 + c2001 + c0021)) / 2;
  const c1101 = (g2 * (-c3000 + 3 * c2100 - 3 * c1200 + c0300) + (-c3000 + 2 * c2100 - c1200 + c2001 + c0201)) / 2;
  const c1002 = (c1101 + c1011 + c2001) / THIRD;
  const c0102 = (c1101 + c0111 + c0201) / THIRD;
  const c0012 = (c1011 + c0111 + c0021) / THIRD;
  const c0003 = (c1002 + c0102 + c0012) / THIRD;
  const least = Math.min(...b);
  const [b1, b2, b3, b4] = [(b[0] ?? 0) - least, (b[1] ?? 0) - least, (b[2] ?? 0) - least, THIRD * least];
  return (
    b1 ** 3 * c3000 +
    3 * b1 ** 2 * b2 * c2100 +
    3 * b1 ** 2 * b3 * c2010 +
    3 * b1 ** 2 * b4 * c2001 +
    3 * b1 * b2 ** 2 * c1200 +
    6 * b1 * b2 * b4 * c1101 +
    3 * b1 * b3 ** 2 * c1020 +
    6 * b1 * b3 * b4 * c1011 +
    3 * b1 * b4 ** 2 * c1002 +
    b2 ** 3 * c0300 +
    3 * b2 ** 2 * b3 * c0210 +
    3 * b2 ** 2 * b4 * c0201 +
    3 * b2 * b3 ** 2 * c0120 +
    6 * b2 * b3 * b4 * c0111 +
    3 * b2 * b4 ** 2 * c0102 +
    b3 ** 3 * c0030 +
    3 * b3 ** 2 * b4 * c0021 +
    3 * b3 * b4 ** 2 * c0012 +
    b4 ** 3 * c0003
  );
}

/** The Clough-Tocher interpolant on one triangle at barycentric weights b. */
export function cloughTocherAt(t: Triangulation, triangle: number, b: readonly number[], values: readonly number[], gradients: readonly Gradient[]): number {
  const own = t.triangles[triangle] ?? [0, 0, 0];
  return patchValue(
    edgeControls(t, own, values, gradients),
    [0, 1, 2].map((k) => crossShare(t, triangle, k)),
    b,
  );
}
