// ECDF, LMOMENTS, BARNARD.TEST and BOSCHLOO.TEST against scipy.stats (and statsmodels' DKW band) over the samples
// and tables tests/tools/generate_sample_shape_reference.py drew: each number within a relative 1e-10, the exact
// tests' p-values within PVALUE_TOLERANCE (scipy maximises over the nuisance parameter with shgo, the engine with a
// grid and the bounded method), and an error where scipy answers a number that is not finite. L-moment cases marked
// exact are scipy's formula in fractions, where its float sum loses the high orders' digits.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

interface EcdfCase {
  kind: "ecdf";
  sample: number[];
  x: number[] | null;
  confidence: number;
  rows: number[][];
}

interface LmomentCase {
  kind: "lmoment";
  source: "scipy" | "exact";
  sample: number[];
  orders: number;
  standardize: boolean;
  moments: (number | null)[];
}

interface TableCase {
  kind: "table";
  table: number[][];
  alternative: string;
  pooled: boolean;
  barnard: (number | null)[];
  boschloo: (number | null)[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isMaybeNumberList = (value: unknown): value is (number | null)[] =>
  Array.isArray(value) && value.every((cell) => cell === null || typeof cell === "number");

const isEcdfCase = (value: unknown): value is EcdfCase =>
  isRecord(value) &&
  value["kind"] === "ecdf" &&
  isNumberList(value["sample"]) &&
  (value["x"] === null || isNumberList(value["x"])) &&
  typeof value["confidence"] === "number" &&
  Array.isArray(value["rows"]) &&
  value["rows"].every(isNumberList);

const isLmomentCase = (value: unknown): value is LmomentCase =>
  isRecord(value) &&
  value["kind"] === "lmoment" &&
  (value["source"] === "scipy" || value["source"] === "exact") &&
  isNumberList(value["sample"]) &&
  typeof value["orders"] === "number" &&
  typeof value["standardize"] === "boolean" &&
  isMaybeNumberList(value["moments"]);

const isTableCase = (value: unknown): value is TableCase =>
  isRecord(value) &&
  value["kind"] === "table" &&
  Array.isArray(value["table"]) &&
  value["table"].every(isNumberList) &&
  typeof value["alternative"] === "string" &&
  typeof value["pooled"] === "boolean" &&
  isMaybeNumberList(value["barnard"]) &&
  isMaybeNumberList(value["boschloo"]);

const RELATIVE_TOLERANCE = 1e-10;
const PVALUE_TOLERANCE = 1e-7;
// Orders up to 20 against exact fractions: their weights grow with the order, and their rounding with them.
const HIGH_ORDER_TOLERANCE = 1e-6;

const close = (actual: CellValue | undefined, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(Math.abs(expected), 1e-300);

const column = (values: readonly number[]): number[][] => values.map((value) => [value]);
const isError = (cell: CellValue | undefined): boolean => typeof cell === "string" && cell.startsWith("#");

describeReference(
  "ECDF against scipy.stats.ecdf and statsmodels' DKW band",
  pandasReference("sample-shape-reference.json", isEcdfCase),
  (each) => `${each.sample.length} points, confidence ${each.confidence}`,
  (each) => {
    const n = each.sample.length;
    const given = each.x ?? [];
    const x = given.length === 0 ? "" : `B1:B${given.length}`;
    const formula = `=ECDF(A1:A${n},${x},${each.confidence})`;
    const rows = Array.from({ length: Math.max(n, given.length) }, (_, at) => [each.sample[at] ?? "", given[at] ?? ""]);
    const cells = spilledBeside(formula, rows);
    assert.deepEqual(cells[0], ["x", "cdf", "lower", "upper"], formula);
    assert.equal(cells.length - 1, each.rows.length, formula);
    each.rows.forEach((row, at) =>
      row.forEach((value, col) =>
        assert.ok(close(cells[at + 1]?.[col], value, RELATIVE_TOLERANCE), `${formula} ${at},${col}: ${String(cells[at + 1]?.[col])} vs ${value}`),
      ),
    );
  },
);

describeReference(
  "LMOMENTS against scipy.stats.lmoment",
  pandasReference("sample-shape-reference.json", isLmomentCase),
  (each) => `${each.sample.length} points, ${each.orders} orders, standardize ${each.standardize}`,
  (each) => {
    const n = each.sample.length;
    const formula = `=LMOMENTS(A1:A${n},${each.orders},${each.standardize ? "TRUE" : "FALSE"})`;
    const values = spilledBeside(formula, column(each.sample)).map((row) => row[1]);
    const spread = Math.max(1, each.standardize ? 1 : Math.abs(each.moments[1] ?? 1));
    const agrees = (value: CellValue | undefined, moment: number): boolean =>
      each.source === "exact"
        ? Math.abs(Number(value) - moment) <= HIGH_ORDER_TOLERANCE * Math.max(spread, Math.abs(moment))
        : close(value, moment, RELATIVE_TOLERANCE) || Math.abs(Number(value) - moment) < 1e-12;
    each.moments.forEach((moment, at) =>
      assert.ok(moment === null ? values[at] === "#DIV/0!" : agrees(values[at], moment), `${formula} ${at}: ${String(values[at])} vs ${moment}`),
    );
  },
);

describeReference(
  "BARNARD.TEST and BOSCHLOO.TEST against scipy.stats",
  pandasReference("sample-shape-reference.json", isTableCase),
  (each) => `${JSON.stringify(each.table)}, ${each.alternative}`,
  (each) => {
    const table = `{${each.table.map((row) => row.join(",")).join(";")}}`;
    const checks: [string, (number | null)[]][] = [
      [`=BARNARD.TEST(${table},"${each.alternative}",TRUE,${each.pooled ? "TRUE" : "FALSE"})`, each.barnard],
      [`=BOSCHLOO.TEST(${table},"${each.alternative}",TRUE)`, each.boschloo],
    ];
    checks.forEach(([formula, [statistic, pvalue]]) => {
      const cells = spilledBeside(formula, [[""]]);
      if (pvalue === null || pvalue === undefined) {
        assert.deepEqual(cells, [["#DIV/0!"]], formula);
        return;
      }
      const values = cells.map((row) => row[1]);
      assert.ok(
        statistic === null || statistic === undefined
          ? isError(values[0])
          : close(values[0], statistic, RELATIVE_TOLERANCE) || Math.abs(Number(values[0]) - statistic) < 1e-12,
        `${formula} statistic: ${String(values[0])} vs ${statistic}`,
      );
      assert.ok(Math.abs(Number(values[1]) - pvalue) <= PVALUE_TOLERANCE, `${formula} pvalue: ${String(values[1])} vs ${pvalue}`);
    });
  },
);
