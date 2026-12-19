// Programs on which rounding decides where an SLSQP search stops, in scipy as here (docs/functions.md): in f's
// forward differences ("difference") or in the subproblem's solver ("subproblem"). The last places of each end point
// are one machine's, so the tests hold what any rounding keeps.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { constrainedMinimum } from "../../src/engine/functions/slsqp-math.ts";
import { solveQuadraticProgram } from "../../src/engine/functions/quadratic-program-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { LinearRows } from "../../src/engine/functions/linear-program-math.ts";
import { field, isNumbers, scale } from "./minimizeConstraintsShared.ts";
import { dot, times } from "./quadraticProgramGenerator.ts";
import { referenceCases } from "./referenceFixture.ts";

// Kraft's absolute accuracy: his tests cannot tell two points whose f differ by less.
const KRAFT_ACCURACY = 1e-6;
// How far beside the minimum rounding can leave x, relative to max(1, |x|).
const ROUNDING_SCATTER = 5e-3;
// A row's miss, relative to its level.
const ROW_TOLERANCE = 1e-8;
const EVALUATIONS = 100000;

type Side = number | null;
interface RoundingCase {
  label: string;
  rounding: string;
  q: number[][];
  c: number[];
  factor: number;
  variables: number[];
  bounds: { lower: Side; upper: Side }[];
  inequalities: LinearRows;
  equalities: LinearRows;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isTable = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
const isSide = (value: unknown): value is Side => value === null || typeof value === "number";
const isBound = (value: unknown): boolean => isObject(value) && isSide(field(value, "lower")) && isSide(field(value, "upper"));
const isRows = (value: unknown): value is LinearRows => isObject(value) && isTable(field(value, "coefficients")) && isNumbers(field(value, "rhs"));
const isBounds = (value: unknown): boolean => Array.isArray(value) && value.every(isBound);

const isRoundingCase = (value: unknown): value is RoundingCase =>
  isObject(value) &&
  ["label", "rounding"].every((key) => typeof field(value, key) === "string") &&
  typeof field(value, "factor") === "number" &&
  isTable(field(value, "q")) &&
  ["c", "variables"].every((key) => isNumbers(field(value, key))) &&
  isBounds(field(value, "bounds")) &&
  ["inequalities", "equalities"].every((key) => isRows(field(value, key)));

/** The case's program in x (its q and c are over x / variables, times factor) and its f, evaluated unscaled. */
function program(given: RoundingCase) {
  const { factor, variables, inequalities, equalities } = given;
  const over = (value: number, at: number): number => value / (variables[at] ?? 1);
  const objective = (x: number[]): number => {
    const y = x.map(over);
    return factor * (0.5 * dot(y, times(given.q, y)) + dot(given.c, y));
  };
  const bounds = given.bounds.map((bound) => ({ lower: bound.lower ?? -Infinity, upper: bound.upper ?? Infinity }));
  const q = given.q.map((row, i) => row.map((value, j) => over(over(value * factor, i), j)));
  return { objective, spec: { q, c: given.c.map((value, at) => over(value * factor, at)), inequalities, equalities, bounds } };
}

const misses = (rows: LinearRows, x: number[]): number[] => rows.coefficients.map((row, at) => (dot(row, x) - (rows.rhs[at] ?? 0)) / scale(rows.rhs[at] ?? 0));

describe("MINIMIZE where rounding decides the end point", () => {
  referenceCases("minimize-rounding-cases.json", isRoundingCase).forEach((given) => {
    it(`stops beside the minimum, f within Kraft's accuracy of it, on ${given.label} (${given.rounding} rounding)`, () => {
      const { objective, spec } = program(given);
      const { bounds: box, inequalities: linearInequalities, equalities: linearEqualities } = spec;
      const exact = solveQuadraticProgram(spec);
      const start = given.c.map(() => 0);
      const found = constrainedMinimum({ objective, start, box, constraints: { linearInequalities, linearEqualities }, evaluations: EVALUATIONS });
      assert.ok(!isSpreadsheetErrorValue(exact) && !isSpreadsheetErrorValue(found) && found.converged, JSON.stringify(found));
      const context = JSON.stringify({ found, exact });
      assert.ok(Math.abs(found.value - objective(exact.x)) < KRAFT_ACCURACY, context);
      found.x.forEach((entry, at) => assert.ok(Math.abs(entry - (exact.x[at] ?? Number.NaN)) <= ROUNDING_SCATTER * scale(exact.x[at] ?? 0), context));
      assert.ok(
        misses(linearInequalities, found.x).every((miss) => miss <= ROW_TOLERANCE) &&
          misses(linearEqualities, found.x).every((miss) => Math.abs(miss) <= ROW_TOLERANCE),
        context,
      );
      found.x.forEach((entry, at) => assert.ok(entry >= (box[at]?.lower ?? -Infinity) && entry <= (box[at]?.upper ?? Infinity), context));
    });
  });
});
