// OUTLIERS' "mad" and "hampel" and ANOMALY.SCORE against the modified z-score and R pracma's hampel written out,
// scikit-learn 1.10.0's LocalOutlierFactor and scipy's mahalanobis. Fixture: tests/tools/generate_anomaly_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AGREEMENT = 1e-12;

interface SeriesCase {
  values: number[];
  mad_threshold: number;
  mad: boolean[];
  k: number;
  t0: number;
  hampel: boolean[];
}

interface TableCase {
  rows: number[][];
  k: number;
  lof: number[];
  mahalanobis: number[];
}

interface AnomalyCase {
  series: SeriesCase;
  table: TableCase;
}

const isAnomalyCase = (value: unknown): value is AnomalyCase =>
  isObject(value) && isObject(Reflect.get(value, "series")) && isObject(Reflect.get(value, "table"));

const column = (values: readonly number[]): string => `{${values.join(";")}}`;
const table = (rows: readonly (readonly number[])[]): string => `{${rows.map((row) => row.join(",")).join(";")}}`;
const spilledColumn = (formula: string): CellValue[] => spilledBeside(formula, [[0]]).map((row) => row[0] ?? "");

function closeAll(actual: readonly CellValue[], expected: readonly number[], label: string): void {
  assert.equal(actual.length, expected.length, label);
  expected.forEach((value, at) => {
    const got = actual[at];
    assert.ok(typeof got === "number" && Math.abs(got - value) <= AGREEMENT * Math.max(1, Math.abs(value)), `${label} ${at}: ${String(got)} vs ${value}`);
  });
}

describe("robust outliers and anomaly scores against their references", () => {
  referenceCases("anomaly-reference.json", isAnomalyCase).forEach(({ series, table: data }, at) => {
    it(`case ${at}`, () => {
      const values = column(series.values);
      assert.deepEqual(spilledColumn(`=OUTLIERS(${values}, "mad", ${series.mad_threshold})`), series.mad);
      assert.deepEqual(spilledColumn(`=OUTLIERS(${values}, "hampel", ${series.t0}, ${series.k})`), series.hampel);
      closeAll(spilledColumn(`=ANOMALY.SCORE(${table(data.rows)}, "lof", ${data.k})`), data.lof, "lof");
      closeAll(spilledColumn(`=ANOMALY.SCORE(${table(data.rows)}, "mahalanobis")`), data.mahalanobis, "mahalanobis");
    });
  });
});
