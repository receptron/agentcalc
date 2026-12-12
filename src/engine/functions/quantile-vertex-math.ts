/**
 * The exact minimum of the check loss Σ ρ_q(y − x·β), a linear program whose optimum lies at a vertex: a
 * β that interpolates p observations (the basis). From the basis of the observations nearest a starting
 * β, each step follows the edge along which the loss falls fastest (one basic observation leaves the
 * fit, above or below it) to the point where the loss stops falling, and the observation met there
 * joins the basis: Barrodale and Roberts' step. The loss is convex, so a vertex no edge improves on is
 * optimal.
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
// Pivots allowed per observation (each one lowers the loss but for ties, which this bounds).
const PIVOTS_PER_ROW = 10;
const BASE_PIVOTS = 100;

interface Vertex {
  basis: number[];
  beta: number[];
  inverse: Matrix;
  residuals: number[];
}

interface Edge {
  position: number;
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

/** Where the descent stands: the vertex reached, and whether no edge lowers the loss there. */
type Walk = { vertex: Vertex; done: boolean } | SpreadsheetError;

/** The loss's rate ρ_q′ for a residual r moving by `change` per unit step. */
function lossRate(r: number, change: number, q: number): number {
  const above = r > 0 || (r === 0 && change > 0);
  return (above ? q : q - 1) * change;
}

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

/** The β through the basis' observations, with the inverse of their rows; null when they are dependent. */
function vertexAt(data: DesignData, basis: number[]): Vertex | null {
  const rows = basis.map((row) => designRow(data.design, row));
  const rowsInverse = inverse(rows);
  if (isSpreadsheetErrorValue(rowsInverse)) return null;
  const beta = rowsInverse.map((row) =>
    dot(
      row,
      basis.map((at) => data.ys[at] ?? 0),
    ),
  );
  const residuals = residualsAt(data, beta).map((r, row) => (basis.includes(row) ? 0 : r));
  return { basis, beta, inverse: rowsInverse, residuals };
}

/** The edge on which basic observation `position` leaves the fit on the side `side` (+1 above, −1 below). */
function edgeOf(data: DesignData, vertex: Vertex, position: number, side: number, q: number): Edge {
  const direction = vertex.inverse.map((row) => -side * (row[position] ?? 0));
  const moves = data.ys.map((_, row) => dot(designRow(data.design, row), direction));
  const own = side > 0 ? q : 1 - q;
  const slope = vertex.residuals.reduce((sum, r, row) => (vertex.basis.includes(row) ? sum : sum + lossRate(r, -(moves[row] ?? 0), q)), own);
  return { position, direction, slope, moves };
}

/** The edge the loss falls fastest along, or null at an optimum. */
function steepestEdge(data: DesignData, vertex: Vertex, q: number): Edge | null {
  const edges = vertex.basis.flatMap((_, position) => [1, -1].map((side) => edgeOf(data, vertex, position, side, q)));
  const best = edges.reduce<Edge | null>((found, edge) => (found === null || edge.slope < found.slope ? edge : found), null);
  if (best === null) return null;
  const movement = best.moves.reduce((sum, move) => sum + Math.abs(move), 0);
  return best.slope < -DESCENT_TOLERANCE * (1 + movement) ? best : null;
}

/** The observation met where the loss along the edge stops falling: each one crossed adds |move| to the slope. */
function entering(vertex: Vertex, edge: Edge): number | null {
  const crossings = vertex.residuals
    .map((r, row) => ({ row, move: edge.moves[row] ?? 0, r }))
    .filter(({ row, r, move }) => !vertex.basis.includes(row) && r !== 0 && Math.sign(r) === Math.sign(move))
    .map(({ row, r, move }) => ({ row, at: r / move, size: Math.abs(move) }))
    .toSorted((a, b) => a.at - b.at);
  const state = { slope: edge.slope };
  const met = crossings.find(({ size }) => {
    state.slope += size;
    return state.slope >= 0;
  });
  return met?.row ?? null;
}

/** One step of the descent: along the steepest edge to the vertex where the loss stops falling. */
function stepFrom(data: DesignData, q: number, walk: Walk): Walk {
  if (isSpreadsheetErrorValue(walk) || walk.done) return walk;
  const { vertex } = walk;
  const edge = steepestEdge(data, vertex, q);
  if (edge === null) return { vertex, done: true };
  const joining = entering(vertex, edge);
  if (joining === null) return NUM_ERROR;
  const next = vertexAt(
    data,
    vertex.basis.map((row, position) => (position === edge.position ? joining : row)),
  );
  return next === null ? NUM_ERROR : { vertex: next, done: false };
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
  const vertex = basis.length === data.design.length ? vertexAt(data, basis) : null;
  if (vertex === null) return NUM_ERROR;
  const steps = BASE_PIVOTS + PIVOTS_PER_ROW * data.ys.length;
  const final = Array.from({ length: steps }).reduce<Walk>((walk) => stepFrom(data, q, walk), { vertex, done: false });
  if (isSpreadsheetErrorValue(final)) return final;
  return final.done ? { beta: final.vertex.beta, residuals: final.vertex.residuals } : NUM_ERROR;
}
