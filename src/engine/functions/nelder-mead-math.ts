// A local minimum of a function of several numbers by the Nelder–Mead simplex search: no
// derivatives, only values, so it works on whatever a workbook calculates. Deterministic.

/** The search's bounds: calculations allowed, and when the simplex counts as converged. */
export interface NelderMeadLimits {
  evaluations: number;
  /** Converged once the simplex's values differ by at most this, relative to their size. */
  valueTolerance: number;
  /** ... and its points by at most this, relative to their size. */
  pointTolerance: number;
  /** A box every point is clipped into, as scipy's search does when given bounds; none when left out. */
  bounds?: Box;
}

export interface Box {
  lower: number[];
  upper: number[];
}

export interface NelderMeadResult {
  x: number[];
  value: number;
  evaluations: number;
  converged: boolean;
}

/** scipy's reflection, expansion, contraction and shrink factors. */
const REFLECT = 1;
const EXPAND = 2;
const CONTRACT = 0.5;
const SHRINK = 0.5;
/** The first simplex steps each coordinate by this share of it, or by ZERO_STEP when it is 0, as scipy does. */
const STEP_SHARE = 0.05;
const ZERO_STEP = 0.00025;

interface Vertex {
  x: number[];
  value: number;
}

/** The search's state: the vertices, best first, the calculations spent and allowed. */
interface Search {
  vertices: Vertex[];
  evaluations: number;
  budget: number;
  f: (x: number[]) => number;
  bounds?: Box;
}

const clipped = (x: number[], box: Box | undefined): number[] =>
  box ? x.map((value, index) => Math.min(Math.max(value, box.lower[index] ?? value), box.upper[index] ?? value)) : x;

/** f at x, or +∞ without calculating once the budget is spent, so a step cannot overrun it. */
const evaluate = (search: Search, unclipped: number[]): Vertex => {
  const x = clipped(unclipped, search.bounds);
  if (search.evaluations >= search.budget) return { x, value: Number.POSITIVE_INFINITY };
  search.evaluations += 1;
  const value = search.f(x);
  return { x, value: Number.isFinite(value) ? value : Number.POSITIVE_INFINITY };
};

const sorted = (vertices: Vertex[]): Vertex[] => vertices.toSorted((a, b) => a.value - b.value);

/** The point `from + factor · (from − to)`, coordinate by coordinate. */
const along = (from: number[], to: number[], factor: number): number[] => from.map((value, index) => value + factor * (value - (to[index] ?? 0)));

const centroid = (vertices: Vertex[]): number[] =>
  (vertices[0]?.x ?? []).map((_, index) => vertices.reduce((total, vertex) => total + (vertex.x[index] ?? 0), 0) / vertices.length);

/** The vertex to replace the worst with, or null when the simplex must shrink. */
function replacement(search: Search, centre: number[], worst: Vertex): Vertex | null {
  const best = search.vertices[0] ?? worst;
  const secondWorst = search.vertices[search.vertices.length - 2] ?? worst;
  const reflected = evaluate(search, along(centre, worst.x, REFLECT));
  if (reflected.value < best.value) {
    const expanded = evaluate(search, along(centre, worst.x, EXPAND));
    return expanded.value < reflected.value ? expanded : reflected;
  }
  if (reflected.value < secondWorst.value) return reflected;
  const outside = reflected.value < worst.value;
  const contracted = evaluate(search, along(centre, outside ? reflected.x : worst.x, outside ? CONTRACT : -CONTRACT));
  return contracted.value <= (outside ? reflected.value : worst.value) ? contracted : null;
}

/** One step: the worst vertex replaced by a better point, or every vertex moved halfway to the best. */
function step(search: Search): void {
  const worst = search.vertices[search.vertices.length - 1];
  const best = search.vertices[0];
  if (!worst || !best) return;
  const centre = centroid(search.vertices.slice(0, -1));
  const better = replacement(search, centre, worst);
  const vertices = better
    ? [...search.vertices.slice(0, -1), better]
    : [best, ...search.vertices.slice(1).map((vertex) => evaluate(search, along(best.x, vertex.x, -SHRINK)))];
  search.vertices = sorted(vertices);
}

const scale = (value: number): number => Math.max(1, Math.abs(value));

/** Whether the simplex has closed in: its values and its points all within the tolerances. */
function converged(search: Search, limits: NelderMeadLimits): boolean {
  const [best, ...others] = search.vertices;
  if (!best) return true;
  const valuesClose = others.every((vertex) => Math.abs(vertex.value - best.value) <= limits.valueTolerance * scale(best.value));
  const pointsClose = others.every((vertex) =>
    vertex.x.every((value, index) => Math.abs(value - (best.x[index] ?? 0)) <= limits.pointTolerance * scale(best.x[index] ?? 0)),
  );
  return valuesClose && pointsClose;
}

/** The start's coordinate stepped as scipy steps it: by STEP_SHARE of itself, or by ZERO_STEP from 0. */
const stepped = (value: number): number => (value === 0 ? ZERO_STEP : value * (1 + STEP_SHARE));

/** A first-vertex coordinate inside [lower, upper], so clipping cannot fold it onto the start and collapse the simplex:
 *  the usual step, else the same step the other way, else halfway to the farther bound. A fixed coordinate stays put. */
function steppedInside(value: number, lower: number, upper: number): number {
  const forward = stepped(value);
  const inside = (x: number): boolean => x >= lower && x <= upper;
  if (inside(forward)) return forward;
  const backward = 2 * value - forward;
  if (inside(backward)) return backward;
  return upper - value >= value - lower ? value + (upper - value) / 2 : value - (value - lower) / 2;
}

function firstStep(value: number, index: number, box: Box | undefined): number {
  return box ? steppedInside(value, box.lower[index] ?? value, box.upper[index] ?? value) : stepped(value);
}

/** The first simplex: the start, and the start with each coordinate stepped in turn. */
function firstVertices(search: Search, start: number[]): Vertex[] {
  const origin = clipped(start, search.bounds);
  const moved = origin.map((_, index) => origin.map((value, at) => (at === index ? firstStep(value, at, search.bounds) : value)));
  return sorted([origin, ...moved].map((x) => evaluate(search, x)));
}

/** A local minimum of f from `start`, within the limits, or wherever it is when `stopped` says so. A value that is no finite number counts as +∞. */
export function nelderMead(f: (x: number[]) => number, start: number[], limits: NelderMeadLimits, stopped: () => boolean = () => false): NelderMeadResult {
  const search: Search = { vertices: [], evaluations: 0, budget: limits.evaluations, f, bounds: limits.bounds };
  search.vertices = firstVertices(search, start);
  while (search.evaluations < limits.evaluations && !converged(search, limits) && !stopped()) step(search);
  const best = search.vertices[0] ?? { x: start, value: Number.POSITIVE_INFINITY };
  return { x: best.x, value: best.value, evaluations: search.evaluations, converged: converged(search, limits) };
}
