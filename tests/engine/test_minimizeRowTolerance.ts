// Documented limits of MINIMIZE's SLSQP where scipy accepts a row's miss that MINIMIZE does not
// (fixtures/minimize-row-tolerance-reference.json, from tests/tools/generate_minimize_row_tolerance_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactDot } from "../../src/engine/functions/exact-residual-math.ts";
import { LOCATION_TOLERANCE, scale, spilled } from "./minimizeConstraintsShared.ts";
import { field, isNumbers } from "./fixtureGuards.ts";
import { referenceCases } from "./referenceFixture.ts";

// The total miss Kraft's tests hold the rows to, and the share of max(1, |x|, |b|) each row is met to.
const KRAFT_ACCURACY = 1e-6;
const ROW_SHARE = 1e-9;
// What lifts f's changes above Kraft's accuracy.
const SCALE_UP = 1000;

interface RowCase {
  label: string;
  lambda: string;
  start: number[];
  row: number[];
  rhs: number;
  stop: number[];
  minimum: number[];
  scipy_x: number[][];
  scipy_from_stop: number[][];
  scipy_row_scaled: number[][];
}

const isRowCase = (value: unknown): value is RowCase => {
  if (typeof value !== "object" || value === null) return false;
  const isAnswers = (key: string): boolean => {
    const answers = field(value, key);
    return Array.isArray(answers) && answers.every(isNumbers);
  };
  return (
    ["label", "lambda"].every((key) => typeof field(value, key) === "string") &&
    typeof field(value, "rhs") === "number" &&
    ["start", "row", "stop", "minimum"].every((key) => isNumbers(field(value, key))) &&
    ["scipy_x", "scipy_from_stop", "scipy_row_scaled"].every(isAnswers)
  );
};

const cases = referenceCases("minimize-row-tolerance-reference.json", isRowCase);

function labelled(label: string): RowCase[] {
  const found = cases.filter((given) => given.label === label);
  assert.ok(found.length > 0, label);
  return found;
}

const searched = ({ lambda, row, rhs }: RowCase, start: number[], factor = 1): unknown[] =>
  spilled(`=MINIMIZE(LAMBDA(p,${factor}*(${lambda})),{${start.join(",")}},,,,,,{${row.join(",")}},${rhs})`);

/** The row's miss at x, summed exactly. */
const miss = ({ row, rhs }: RowCase, x: number[]): number => Math.abs(exactDot([...row, rhs], [...x, -1]));

function assertBeside(x: unknown[], expected: number[]): void {
  assert.ok(isNumbers(x), String(x));
  expected.forEach((value, at) => assert.ok(Math.abs((x[at] ?? Number.NaN) - value) <= LOCATION_TOLERANCE * scale(value), String(x)));
}

describe("MINIMIZE where x is too large for a row to be met (a documented limit)", () => {
  const given = labelled("large")[0];
  assert.ok(given);
  const nearest = given.minimum[0] ?? Number.NaN;

  it("is #NUM!, with no x beside the row's level meeting it as Kraft's tests need", () => {
    const unitInLastPlace = 2 ** (Math.floor(Math.log2(nearest)) - 52);
    [-1, 0, 1].forEach((steps) => assert.ok(miss(given, [nearest + steps * unitInLastPlace]) > KRAFT_ACCURACY));
    [given.start, given.stop].forEach((start) => assert.deepEqual(searched(given, start), ["#NUM!"]));
  });

  it("is where scipy answers, its rounded sum reading the miss as 0", () => {
    [...given.scipy_x, ...given.scipy_from_stop].forEach((x) => assertBeside(x, given.minimum));
  });

  it("answers with x in larger units", () => assertBeside(spilled("=MINIMIZE(LAMBDA(p,1E6*SUM(p)),0,,,,,,7,1E6)"), [nearest / 1e6]));
});

describe("MINIMIZE where scipy stops on a row's miss (a documented limit)", () => {
  labelled("missed").forEach((given) => {
    const tolerance = (x: number[]): number => ROW_SHARE * Math.max(1, Math.abs(given.rhs), ...x.map(Math.abs));

    it(`goes on to meet the row, and stops short of the minimum: ${given.lambda}`, () => {
      const answer = searched(given, given.start);
      assertBeside(answer, given.stop);
      assert.ok(isNumbers(answer));
      const x = answer.slice(0, given.start.length);
      assert.ok(miss(given, x) <= tolerance(x), String(x));
    });

    it(`is where scipy stops at its start, which misses the row by more than MINIMIZE's tolerance: ${given.lambda}`, () => {
      given.scipy_x.forEach((x) => {
        assertBeside(x, given.start);
        assert.ok(miss(given, x) > tolerance(x) && miss(given, x) < KRAFT_ACCURACY, String(x));
      });
    });

    it(`is where scipy stops too, once the row is scaled up so that its test sees the miss: ${given.lambda}`, () =>
      given.scipy_row_scaled.forEach((x) => assertBeside(x, given.stop)));

    it(`reaches the minimum with f scaled up: ${given.lambda}`, () => assertBeside(searched(given, given.start, SCALE_UP), given.minimum));
  });
});
