// A sandwich covariance keeps a small variance beside larger terms that cancel (#525): every variance is a sum of
// squares in the coefficients' coordinates, the scores formed exactly before they are rounded within the work budget
// and summed exactly in those coordinates past it. The reference diagonals are exact rationals from
// tests/tools/generate_covariance_cancellation_reference.py.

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
const GROUP_SIZE = 3;
const LARGE_OFFSET = 2 ** 40;
// Scores of ±1e154 in a window of two cancel; alone at the ends each squares to 1e308 over the window's 2.
const HALF_LARGE = 5e153;
const LARGE_VARIANCE = 1e308;
// Each start puts the clustered Wald test's three group scores at zero and an opposite pair.
const RANK_ONE_STARTS = [7, 10, 18, 32, 48];
// Rows 5 and 6 alone carry the cross term, far below the variances the other rows give.
const HUGE_RESIDUAL = 6e150;
const TINY_RESIDUAL = 6e-50;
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

// A block of this many columns, each one observation at this value, independent of the case's columns: it changes
// neither the case's variances nor its uncorrected factors, but its units take the design past the exact scores' budget.
const BLOCK_SIZE = 26;
const BLOCK_VALUE = 0.1;

/** The case with the independent block appended: zero rows and zero residuals for the case's columns, group 0. */
function withIndependentBlock({ columns, residuals, groups }: Case): { columns: number[][]; residuals: number[]; groups: number[] } {
  const count = residuals.length;
  const padding = Array.from({ length: BLOCK_SIZE }, () => 0);
  const block = Array.from({ length: BLOCK_SIZE }, (_, j) => Array.from({ length: count + BLOCK_SIZE }, (_cell, i) => (i === count + j ? BLOCK_VALUE : 0)));
  return { columns: [...columns.map((column) => [...column, ...padding]), ...block], residuals: [...residuals, ...padding], groups: [...groups, ...padding] };
}

/** The case's own factor on its cluster or HAC reference: G/(G − 1)·(n − 1)/(n − k), or n/(n − k). */
function referenceFactor({ columns, residuals, groups }: Case, kind: "cluster" | "hac"): number {
  const [n, k, count] = [residuals.length, columns.length, new Set(groups).size];
  return kind === "cluster" ? (count / (count - 1)) * ((n - 1) / (n - k)) : n / (n - k);
}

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

describe("a sandwich covariance past the exact scores' work budget (#525)", () => {
  it("keeps the variances beside cancelling terms when an independent block's units take the design to doubles", () => {
    CASES.forEach((entry, index) => {
      const wide = withIndependentBlock(entry);
      const own = (covariance: unknown, label: string): number[] => diagonalOf(covariance, label).slice(0, entry.columns.length);
      assertNear(
        own(robustCovariance(wide.columns, wide.residuals, false, "hc0"), `${index} hc0`),
        entry.diagonals["hc0"],
        RELATIVE_TOLERANCE.plain,
        `case ${index} hc0`,
      );
      const cluster = scoreCovariance(wide.columns, wide.residuals, false, {
        kind: "cluster",
        groups: wide.groups,
        count: new Set(wide.groups).size,
        corrected: false,
      });
      const clusterReference = entry.diagonals["cluster"]?.map((value) => value / referenceFactor(entry, "cluster"));
      assertNear(own(cluster, `${index} cluster`), clusterReference, RELATIVE_TOLERANCE.plain, `case ${index} cluster`);
      const hac = scoreCovariance(wide.columns, wide.residuals, false, { kind: "hac", maxLags: HAC_LAGS, corrected: false });
      const hacReference = entry.diagonals["hac"]?.map((value) => value / referenceFactor(entry, "hac"));
      assertNear(own(hac, `${index} hac`), hacReference, RELATIVE_TOLERANCE.plain, `case ${index} hac`);
    });
  });
});

describe("a sandwich covariance where the scores cancel exactly or pass the number range (#525)", () => {
  it("gives a cluster whose scores cancel exactly an error of 0, at any x offset", () => {
    [0, LARGE_OFFSET].forEach((offset) => {
      const rows = [2, -1, 2, 2, -1, 2].map((y, row) => [y, offset + (row % GROUP_SIZE), row < GROUP_SIZE ? 1 : 2]);
      const [, constant, slope] = spilledBeside('=OLS(A1:A6,B1:B6,TRUE,FALSE,"cluster",C1:C6)', rows);
      assert.deepEqual([constant?.[2], slope?.[2], constant?.[3]], [0, 0, "#NUM!"], `offset ${offset}`);
    });
  });

  it("answers #NUM! for a clustered Wald test whose group scores have rank 1", () => {
    const residuals = [1, -2, 1, 1, 0, 2, -1, 0, -2];
    RANK_ONE_STARTS.forEach((first) => {
      const rows = residuals.map((residual, row) => [1 + residual, 1, first + (row % GROUP_SIZE), Math.floor(row / GROUP_SIZE) + 1]);
      const table = spilledBeside('=OLS(A1:A9,B1:C9,FALSE,FALSE,"cluster",D1:D9)', rows);
      assert.equal(table.find((row) => row[0] === "F-statistic")?.[1], "#NUM!", `x from ${first}`);
    });
  });

  it("sums HAC's scores near the largest double without overflowing on the way", () => {
    const design = [
      [1, 1, 1, 1],
      [3, 3, 4, 4],
    ];
    const covariance = scoreCovariance(design, [HALF_LARGE, -HALF_LARGE, 0, 0], true, { kind: "hac", maxLags: HAC_LAGS, corrected: false });
    assert.equal(diagonalOf(covariance, "hac")[0], LARGE_VARIANCE);
  });

  it("gives a cluster whose residuals cancel within each group at a constant x an error of 0", () => {
    const rows = [2, 3, -2, 2, 3, -2].map((y, row) => [y, row < GROUP_SIZE ? 0 : 1, row < GROUP_SIZE ? 1 : 2]);
    const [, constant, slope] = spilledBeside('=OLS(A1:A6,B1:B6,TRUE,FALSE,"cluster",C1:C6)', rows);
    assert.deepEqual([constant?.[2], slope?.[2], constant?.[3], slope?.[3]], [0, 0, "#NUM!", "#NUM!"]);
  });

  it("gives HC a constant that is a mean of identical outcomes an error of 0", () => {
    HC_TYPES.forEach((type) => {
      const rows = [1, 1, 2, 0, 1].map((y, row) => [y, row < 2 ? 0 : 1]);
      const [, constant] = spilledBeside(`=OLS(A1:A5,B1:B5,TRUE,FALSE,"${type}")`, rows);
      assert.deepEqual([constant?.[2], constant?.[3]], [0, "#NUM!"], type);
    });
  });

  it("keeps a cross covariance far smaller than the variances beside it", () => {
    const columns = [
      [1, -1, 0, 0, 1, -1, 1, -1],
      [0, 0, 1, -1, 1, -1, -1, 1],
    ];
    const residuals = [HUGE_RESIDUAL, HUGE_RESIDUAL, HUGE_RESIDUAL, HUGE_RESIDUAL, TINY_RESIDUAL, TINY_RESIDUAL, 0, 0];
    const covariance = scoreCovariance(columns, residuals, false, { kind: "hac", maxLags: 0, corrected: false });
    assert.ok(Array.isArray(covariance) && (covariance[0]?.[1] ?? 0) > 0);
  });
});
