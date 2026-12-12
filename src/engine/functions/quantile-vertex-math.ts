/**
 * The exact minimum of the check loss Σ ρ_q(y − x·β), a linear program whose optimum lies at a vertex: a
 * β that interpolates p observations (the basis). From the basis of the observations nearest a starting
 * β, each step follows the edge along which the loss falls fastest (one basic observation leaves the
 * fit, above or below it) to the point where the loss stops falling, and the observation met there
 * joins the basis: Barrodale and Roberts' step. The loss is convex, so a vertex no edge improves on is
 * optimal. A residual of exactly 0 off the basis (a tie: more observations on the fit than coefficients)
 * keeps a side, as the simplex keeps one of each row's two slacks basic: above the fit at first, or the
 * side it left the basis by. An edge that would cross it is then a step of length 0 that only changes the
 * basis; after one, the next edge is the first that lowers the loss (Bland's rule), so the walk does not
 * cycle among the bases of one point.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { designRow, residualsAt, type DesignData } from "./irls-math";
import { inverse, type Matrix } from "./matrix-math";
import { dot, projectedOut } from "./projection";

type Read<T> = T | SpreadsheetError;

// A direction the loss falls along more slowly than this share of its rows' movement is flat.
const DESCENT_TOLERANCE = 1e-12;
// A row whose part independent of the rows already chosen is this share of its length adds nothing.
const INDEPENDENCE_TOLERANCE = 1e-10;
// A residual within this share of the size of y and x·β's terms is rounding: the observation is on the fit.
const RESIDUAL_ROUNDING = 1e-12;
// Pivots allowed per observation (each one lowers the loss but for ties, which this bounds).
const PIVOTS_PER_ROW = 10;
const BASE_PIVOTS = 100;

interface Vertex {
  basis: number[];
  beta: number[];
  inverse: Matrix;
  residuals: number[];
  /** The side (+1 above, −1 below) each observation off the basis counts on while its residual is 0. */
  sides: number[];
}

interface Edge {
  position: number;
  side: number;
  direction: number[];
  slope: number;
  moves: number[];
}

/** The observations chosen so far, with an orthogonal basis of their rows and its squared lengths. */
interface Chosen {
  rows: number[];
  basis: number[][];
  lengths: number[];
}

/** Where the descent stands: the vertex reached, whether the last step had length 0, and whether no
 *  edge lowers the loss there. */
type Walk = { vertex: Vertex; stalled: boolean; done: boolean } | SpreadsheetError;

/** Where the loss along an edge stops falling: the observation met there and the step's length. */
interface Meeting {
  row: number;
  at: number;
}

/** Whether a residual counts as above the fit: positive, or 0 on the side kept above. */
const above = (r: number, side: number): boolean => r > 0 || (r === 0 && side > 0);

/** Up to p observations, nearest the fit first, whose design rows are independent. */
function nearestIndependent(design: number[][], residuals: readonly number[]): number[] {
  const order = residuals.map((r, row) => ({ size: Math.abs(r), row })).toSorted((a, b) => a.size - b.size);
  const chosen: Chosen = { rows: [], basis: [], lengths: [] };
  order.forEach(({ row }) => {
    if (chosen.rows.length === design.length) return;
    const vector = designRow(design, row);
    const { residual } = projectedOut(chosen.basis, chosen.lengths, vector);
    if (Math.sqrt(dot(residual, residual)) <= INDEPENDENCE_TOLERANCE * Math.sqrt(dot(vector, vector))) return;
    chosen.rows.push(row);
    chosen.basis.push(residual);
    chosen.lengths.push(dot(residual, residual));
  });
  return chosen.rows;
}

/** A residual no larger than the rounding of y − x·β's terms: the observation lies on the fit (a tie). */
function isRounding(data: DesignData, beta: readonly number[], row: number, r: number): boolean {
  const size = designRow(data.design, row).reduce((sum, x, j) => sum + Math.abs(x * (beta[j] ?? 0)), Math.abs(data.ys[row] ?? 0));
  return Math.abs(r) <= RESIDUAL_ROUNDING * size;
}

/** The β through the basis' observations, with the inverse of their rows; null when they are dependent. */
function vertexAt(data: DesignData, basis: number[], sides: number[]): Vertex | null {
  const rows = basis.map((row) => designRow(data.design, row));
  const rowsInverse = inverse(rows);
  if (isSpreadsheetErrorValue(rowsInverse)) return null;
  const beta = rowsInverse.map((row) =>
    dot(
      row,
      basis.map((at) => data.ys[at] ?? 0),
    ),
  );
  const residuals = residualsAt(data, beta).map((r, row) => (basis.includes(row) || isRounding(data, beta, row, r) ? 0 : r));
  return { basis, beta, inverse: rowsInverse, residuals, sides };
}

/** The edge on which basic observation `position` leaves the fit on the side `side` (+1 above, −1 below). */
function edgeOf(data: DesignData, vertex: Vertex, position: number, side: number, q: number): Edge {
  const direction = vertex.inverse.map((row) => -side * (row[position] ?? 0));
  const moves = data.ys.map((_, row) => dot(designRow(data.design, row), direction));
  const own = side > 0 ? q : 1 - q;
  const rate = (r: number, row: number): number => (above(r, vertex.sides[row] ?? 1) ? q : q - 1) * -(moves[row] ?? 0);
  const slope = vertex.residuals.reduce((sum, r, row) => (vertex.basis.includes(row) ? sum : sum + rate(r, row)), own);
  return { position, side, direction, slope, moves };
}

const lowers = (edge: Edge): boolean => edge.slope < -DESCENT_TOLERANCE * (1 + edge.moves.reduce((sum, move) => sum + Math.abs(move), 0));

/** The edge to follow: the steepest that lowers the loss, or after a step of length 0 the first; null at an optimum. */
function chosenEdge(data: DesignData, vertex: Vertex, q: number, stalled: boolean): Edge | null {
  const edges = vertex.basis.flatMap((_, position) => [1, -1].map((side) => edgeOf(data, vertex, position, side, q))).filter(lowers);
  if (stalled) return edges[0] ?? null;
  return edges.reduce<Edge | null>((found, edge) => (found === null || edge.slope < found.slope ? edge : found), null);
}

/** Whether moving along the edge carries a residual across the fit: down from above, or up from below. */
const crosses = (r: number, side: number, move: number): boolean => (above(r, side) ? move > 0 : move < 0);

/** The observation met where the loss along the edge stops falling: each one crossed adds |move| to the slope. */
function entering(vertex: Vertex, edge: Edge): Meeting | null {
  const crossings = vertex.residuals
    .map((r, row) => ({ row, move: edge.moves[row] ?? 0, r }))
    .filter(({ row, r, move }) => !vertex.basis.includes(row) && crosses(r, vertex.sides[row] ?? 1, move))
    .map(({ row, r, move }) => ({ row, at: r / move, size: Math.abs(move) }))
    .toSorted((a, b) => a.at - b.at);
  const state = { slope: edge.slope };
  const met = crossings.find(({ size }) => {
    state.slope += size;
    return state.slope >= 0;
  });
  return met ? { row: met.row, at: met.at } : null;
}

/** One step of the descent: along the chosen edge to the vertex where the loss stops falling. */
function stepFrom(data: DesignData, q: number, walk: Walk): Walk {
  if (isSpreadsheetErrorValue(walk) || walk.done) return walk;
  const { vertex } = walk;
  const edge = chosenEdge(data, vertex, q, walk.stalled);
  if (edge === null) return { ...walk, done: true };
  const joining = entering(vertex, edge);
  if (joining === null) return NUM_ERROR;
  const leaving = vertex.basis[edge.position] ?? 0;
  const sides = vertex.sides.map((side, row) => (row === leaving ? edge.side : side));
  const next = vertexAt(
    data,
    vertex.basis.map((row, position) => (position === edge.position ? joining.row : row)),
    sides,
  );
  return next === null ? NUM_ERROR : { vertex: next, stalled: joining.at === 0, done: false };
}

/** The optimum: β, and the residuals, exactly 0 at the observations it interpolates. */
export interface QuantileVertex {
  beta: number[];
  residuals: number[];
}

/** The β minimising the check loss at q, from the vertex nearest `start`; #NUM! when the design has no p independent rows
 *  or the descent has not ended within its step budget. */
export function exactQuantileFit(data: DesignData, q: number, start: readonly number[]): Read<QuantileVertex> {
  const basis = nearestIndependent(data.design, residualsAt(data, start));
  const vertex =
    basis.length === data.design.length
      ? vertexAt(
          data,
          basis,
          data.ys.map(() => 1),
        )
      : null;
  if (vertex === null) return NUM_ERROR;
  const steps = BASE_PIVOTS + PIVOTS_PER_ROW * data.ys.length;
  const final = Array.from({ length: steps }).reduce<Walk>((walk) => stepFrom(data, q, walk), { vertex, stalled: false, done: false });
  if (isSpreadsheetErrorValue(final)) return final;
  return final.done ? { beta: final.vertex.beta, residuals: final.vertex.residuals } : NUM_ERROR;
}
