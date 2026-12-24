// A sandwich covariance keeps a small variance beside larger terms that cancel (#525): each score is taken into the
// coefficients' coordinates before it is summed, so every variance is a sum of squares. The reference diagonals are
// exact rationals from tests/tools/generate_covariance_cancellation_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { robustCovariance, type RobustType } from "../../src/engine/functions/robust-covariance-math.ts";
import { scoreCovariance, type ScoreRule } from "../../src/engine/functions/cluster-hac-covariance-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const HC_TYPES: readonly RobustType[] = ["hc0", "hc1", "hc2", "hc3"];
// HC2 and HC3 divide by 1 − h, whose own rounding the leverages carry.
const RELATIVE_TOLERANCE = { plain: 1e-13, leveraged: 1e-6 };
const HAC_LAGS = 1;
const ISSUE_SMALL = 2 ** -30;
// The issue's constant: half the first cell's residual in each of two clusters, times CRV1's 2·7/4.
const ISSUE_CONSTANT_ERROR = Math.sqrt(1.75) * ISSUE_SMALL;

interface Case {
  columns: number[][];
  residuals: number[];
  groups: number[];
  diagonals: Record<string, number[]>;
}
const isCase = (value: unknown): value is Case =>
  typeof value === "object" &&
  value !== null &&
  ["columns", "residuals", "groups"].every((key) => Array.isArray(Reflect.get(value, key))) &&
  typeof Reflect.get(value, "diagonals") === "object";
const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/covariance-cancellation-reference.json", import.meta.url), "utf8"));
const read: unknown = typeof fixture === "object" && fixture !== null ? Reflect.get(fixture, "cases") : undefined;
if (!Array.isArray(read) || !read.every(isCase)) throw new Error("covariance-cancellation fixture is malformed");
const CASES: Case[] = read;

/** The diagonal of a covariance, or a failure naming the case. */
function diagonalOf(covariance: unknown, label: string): number[] {
  if (!Array.isArray(covariance) || isSpreadsheetErrorValue(covariance)) throw new Error(`${label}: no covariance`);
  return covariance.map((row: unknown, j) => (Array.isArray(row) ? Number(row[j]) : Number.NaN));
}

function assertNear(found: number[], expected: number[] | undefined, tolerance: number, label: string): void {
  assert.ok(expected, label);
  expected.forEach((value, j) =>
    assert.ok(Math.abs((found[j] ?? Number.NaN) - value) <= tolerance * Math.abs(value), `${label} [${j}]: ${found[j]} vs ${value}`),
  );
}

const clusterRule = ({ groups }: Case): ScoreRule => ({ kind: "cluster", groups, count: new Set(groups).size });

describe("a sandwich covariance beside cancelling terms (#525)", () => {
  it("has HC0-HC3 within rounding of the exact variances", () => {
    CASES.forEach((entry, index) => {
      HC_TYPES.forEach((type) => {
        const found = diagonalOf(robustCovariance(entry.columns, entry.residuals, false, type), `${index} ${type}`);
        const tolerance = type === "hc0" || type === "hc1" ? RELATIVE_TOLERANCE.plain : RELATIVE_TOLERANCE.leveraged;
        assertNear(found, entry.diagonals[type], tolerance, `case ${index} ${type}`);
      });
    });
  });

  it("has the clustered and Newey-West variances within rounding of the exact ones", () => {
    CASES.forEach((entry, index) => {
      const clustered = diagonalOf(scoreCovariance(entry.columns, entry.residuals, false, clusterRule(entry)), `${index} cluster`);
      assertNear(clustered, entry.diagonals["cluster"], RELATIVE_TOLERANCE.plain, `case ${index} cluster`);
      const hac = diagonalOf(scoreCovariance(entry.columns, entry.residuals, false, { kind: "hac", maxLags: HAC_LAGS, corrected: true }), `${index} hac`);
      assertNear(hac, entry.diagonals["hac"], RELATIVE_TOLERANCE.plain, `case ${index} hac`);
    });
  });

  it("answers DID's clustered constant error, t and p where the first cell's residuals are tiny", () => {
    const cells = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ];
    const offsets = [ISSUE_SMALL, 2, 3, 4];
    const rows = [1, -1].flatMap((sign, group) => cells.map(([treated, post], cell) => [1 + sign * (offsets[cell] ?? 0), treated ?? 0, post ?? 0, group + 1]));
    const constant = spilledBeside("=DID(A1:A8,B1:B8,C1:C8,,D1:D8)", rows)[1] ?? [];
    assert.equal(constant[2], ISSUE_CONSTANT_ERROR);
    assert.equal(typeof constant[3], "number");
    assert.equal(typeof constant[4], "number");
  });
});
