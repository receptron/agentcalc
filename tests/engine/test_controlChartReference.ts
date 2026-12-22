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
const LETTERS = 26;
const CHART_HEADER = ["point", "value", "center", "lcl", "ucl", "out_of_control"];
const CUSUM_HEADER = ["point", "upper", "lower", "lcl", "ucl", "out_of_control"];
const CAPABILITY_NAMES = ["cp", "cpl", "cpu", "cpk", "pp", "ppl", "ppu", "ppk", "mean", "sigma_within", "sigma_overall"];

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
  subgroup: number | null;
  lsl: number | null;
  usl: number | null;
  answer: (number | null)[];
}

type ControlCase = ChartCase | CapabilityCase;

const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isNumberRows = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumbers);
const isAnswerRows = (value: unknown): value is Answer[][] =>
  Array.isArray(value) &&
  value.every((row) => Array.isArray(row) && row.every((cell) => cell === null || typeof cell === "number" || typeof cell === "boolean"));

function isControlCase(value: unknown): value is ControlCase {
  if (!isObject(value) || !isNumberRows(field(value, "values"))) return false;
  if (field(value, "kind") === "capability") return Array.isArray(field(value, "answer"));
  return field(value, "kind") === "chart" && typeof field(value, "chart") === "string" && isAnswerRows(field(value, "chart_rows"));
}

/** A spreadsheet column's letters: 1 is A, 27 is AA. */
const columnLetters = (column: number): string =>
  column <= LETTERS ? String.fromCharCode(64 + column) : columnLetters(Math.floor((column - 1) / LETTERS)) + columnLetters(((column - 1) % LETTERS) + 1);
const blockOf = (values: readonly (readonly number[])[]): string => `A1:${columnLetters(values[0]?.length ?? 1)}${values.length}`;
const written = (value: number | null): string => (value === null ? "" : String(value));
const sizesWritten = (sizes: number | number[] | null): string => (sizes === null ? "" : Array.isArray(sizes) ? `{${sizes.join(",")}}` : String(sizes));

function close(actual: CellValue | undefined, expected: Answer, label: string): void {
  if (typeof expected === "number") {
    assert.ok(
      typeof actual === "number" && Math.abs(actual - expected) <= AGREEMENT * Math.max(1, Math.abs(expected)),
      `${label}: ${String(actual)} vs ${expected}`,
    );
    return;
  }
  assert.equal(actual, expected, label);
}

function expectRows(actual: CellValue[][], expected: Answer[][], header: string[], label: string): void {
  assert.deepEqual(actual[0], header, `${label}: header`);
  assert.equal(actual.length, expected.length + 1, `${label}: row count`);
  expected.forEach((row, r) => row.forEach((cell, c) => close(actual[r + 1]?.[c], cell, `${label} [${r}, ${c}]`)));
}

function fixtureConstants(): { d2: number[]; d3: number[] } {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${FIXTURE}`, import.meta.url), "utf8"));
  const constants = isObject(parsed) ? field(parsed, "constants") : undefined;
  const d2 = isObject(constants) ? field(constants, "d2") : undefined;
  const d3 = isObject(constants) ? field(constants, "d3") : undefined;
  assert.ok(isNumbers(d2) && isNumbers(d3) && d2.length === d3.length, "the fixture holds d2 and d3");
  return { d2, d3 };
}

function expectCapability(testCase: CapabilityCase): void {
  const formula = `=CAPABILITY(${blockOf(testCase.values)}, ${written(testCase.lsl)}, ${written(testCase.usl)}, ${written(testCase.subgroup)})`;
  const answer = spilledBeside(formula, testCase.values);
  assert.deepEqual(
    answer.map((row) => row[0]),
    CAPABILITY_NAMES,
    formula,
  );
  testCase.answer.forEach((value, r) => {
    if (value === null) assert.equal(answer[r]?.[1], "#N/A", `${formula} [${r}]`);
    else close(answer[r]?.[1], value, `${formula} [${r}]`);
  });
}

function expectChart(testCase: ChartCase): void {
  const call = `CONTROL.CHART(${blockOf(testCase.values)}, "${testCase.chart}", ${sizesWritten(testCase.sizes)}`;
  const header = testCase.chart === "cusum" ? CUSUM_HEADER : CHART_HEADER;
  expectRows(spilledBeside(`=${call})`, testCase.values), testCase.chart_rows, header, call);
  if (testCase.dispersion_rows !== null)
    expectRows(spilledBeside(`=${call}, "dispersion")`, testCase.values), testCase.dispersion_rows, header, `${call} dispersion`);
}

describe("CONTROL.CHART and CAPABILITY against qcc's formulas", () => {
  it("holds the d2 and d3 the generator integrates, and nothing past them", () => {
    const { d2, d3 } = fixtureConstants();
    d2.forEach((value, at) => {
      const engine = rangeConstants(at + SMALLEST_SIZE);
      assert.ok(engine !== undefined, `constants for ${at + SMALLEST_SIZE}`);
      close(engine.d2, value, `d2(${at + SMALLEST_SIZE})`);
      close(engine.d3, d3[at] ?? Number.NaN, `d3(${at + SMALLEST_SIZE})`);
    });
    assert.equal(rangeConstants(d2.length + SMALLEST_SIZE), undefined);
  });

  referenceCases(FIXTURE, isControlCase).forEach((testCase, at) => {
    if (testCase.kind === "capability") it(`CAPABILITY case ${at}`, () => expectCapability(testCase));
    else it(`CONTROL.CHART ${testCase.chart} case ${at}`, () => expectChart(testCase));
  });
});
