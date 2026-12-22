// CONTROL.CHART and CAPABILITY against R qcc's formulas, reproduced in numpy with d2 and d3 integrated by scipy.
// Fixture: tests/tools/generate_control_chart_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { rangeConstants } from "../../src/engine/functions/control-chart-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

const AGREEMENT = 1e-9;
const FIXTURE = "control-chart-reference.json";
const SMALLEST_SIZE = 2;

type Answer = number | boolean | null;

interface ChartCase {
  kind: "chart";
  chart: string;
  values: number[][];
  sizes: number | number[] | null;
  chart_rows: Answer[][];
  dispersion_rows: Answer[][] | null;
}

interface CapabilityCase {
  kind: "capability";
  values: number[][];
  lsl: number | null;
  usl: number | null;
  answer: (number | null)[];
}

type ControlCase = ChartCase | CapabilityCase;

const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isNumberRows = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "number"));
const isAnswerRows = (value: unknown): value is Answer[][] =>
  Array.isArray(value) &&
  value.every((row) => Array.isArray(row) && row.every((cell) => cell === null || typeof cell === "number" || typeof cell === "boolean"));

function isControlCase(value: unknown): value is ControlCase {
  if (!isObject(value) || !isNumberRows(field(value, "values"))) return false;
  if (field(value, "kind") === "capability") return Array.isArray(field(value, "answer"));
  return field(value, "kind") === "chart" && typeof field(value, "chart") === "string" && isAnswerRows(field(value, "chart_rows"));
}

const COLUMNS = "ABCDEFGHIJ";
const blockOf = (values: readonly (readonly number[])[]): string => `A1:${COLUMNS[(values[0]?.length ?? 1) - 1] ?? "A"}${values.length}`;
const written = (value: number | null): string => (value === null ? "" : String(value));
const sizesWritten = (sizes: number | number[] | null): string => (sizes === null ? "" : Array.isArray(sizes) ? `{${sizes.join(",")}}` : String(sizes));

function close(actual: CellValue, expected: Answer, label: string): void {
  if (typeof expected === "number") {
    assert.ok(
      typeof actual === "number" && Math.abs(actual - expected) <= AGREEMENT * Math.max(1, Math.abs(expected)),
      `${label}: ${String(actual)} vs ${expected}`,
    );
    return;
  }
  assert.equal(actual, expected, label);
}

function expectRows(actual: CellValue[][], expected: Answer[][], label: string): void {
  assert.equal(actual.length, expected.length + 1, `${label}: row count`);
  expected.forEach((row, r) => row.forEach((cell, c) => close(actual[r + 1]?.[c] ?? null, cell, `${label} [${r}, ${c}]`)));
}

const cases = referenceCases(FIXTURE, isControlCase);

describe("CONTROL.CHART and CAPABILITY against qcc's formulas", () => {
  it("holds the d2 and d3 the generator integrates", () => {
    const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${FIXTURE}`, import.meta.url), "utf8"));
    const constants = isObject(parsed) ? field(parsed, "constants") : undefined;
    const d2 = isObject(constants) ? field(constants, "d2") : undefined;
    const d3 = isObject(constants) ? field(constants, "d3") : undefined;
    assert.ok(Array.isArray(d2) && Array.isArray(d3) && d2.length === d3.length);
    d2.forEach((value: unknown, at) => {
      const engine = rangeConstants(at + SMALLEST_SIZE);
      close(engine?.d2 ?? null, typeof value === "number" ? value : null, `d2(${at + SMALLEST_SIZE})`);
      const spread: unknown = d3[at];
      close(engine?.d3 ?? null, typeof spread === "number" ? spread : null, `d3(${at + SMALLEST_SIZE})`);
    });
    assert.equal(rangeConstants(d2.length + SMALLEST_SIZE), undefined);
  });

  cases.forEach((testCase, at) => {
    if (testCase.kind === "capability") {
      it(`CAPABILITY case ${at}`, () => {
        const formula = `=CAPABILITY(${blockOf(testCase.values)}, ${written(testCase.lsl)}, ${written(testCase.usl)})`;
        const answer = spilledBeside(formula, testCase.values).map((row) => row[1] ?? null);
        testCase.answer.forEach((value, r) => {
          const cell = answer[r] ?? null;
          if (value === null) assert.equal(cell, "#N/A", `${formula} [${r}]`);
          else close(cell, value, `${formula} [${r}]`);
        });
      });
      return;
    }
    it(`CONTROL.CHART ${testCase.chart} case ${at}`, () => {
      const call = `CONTROL.CHART(${blockOf(testCase.values)}, "${testCase.chart}", ${sizesWritten(testCase.sizes)}`;
      expectRows(spilledBeside(`=${call})`, testCase.values), testCase.chart_rows, call);
      if (testCase.dispersion_rows !== null)
        expectRows(spilledBeside(`=${call}, "dispersion")`, testCase.values), testCase.dispersion_rows, `${call} dispersion`);
    });
  });
});
