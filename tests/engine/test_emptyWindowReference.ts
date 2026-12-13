// RESAMPLE's period with no dates and ROLLING's duration window with no points against what pandas answers over
// nothing (tests/tools/generate_empty_window_reference.py): sum, count and the count of missing values (COUNTBLANK)
// 0, prod 1, every other aggregation NaN.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

interface EmptyCase {
  function: string;
  resample: number | string;
  rolling: number | string;
}

interface EmptyReference {
  dates: number[];
  values: number[];
  cases: EmptyCase[];
}

const isAnswer = (value: unknown): value is number | string => typeof value === "number" || typeof value === "string";
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");
const isEmptyCase = (value: unknown): value is EmptyCase =>
  typeof value === "object" &&
  value !== null &&
  "function" in value &&
  typeof value.function === "string" &&
  "resample" in value &&
  isAnswer(value.resample) &&
  "rolling" in value &&
  isAnswer(value.rolling);

function emptyReference(): EmptyReference {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/empty-window-reference.json", import.meta.url), "utf8"));
  if (typeof parsed !== "object" || parsed === null || !("dates" in parsed) || !("values" in parsed) || !("cases" in parsed))
    return { dates: [], values: [], cases: [] };
  const { dates, values, cases } = parsed;
  return { dates: isNumbers(dates) ? dates : [], values: isNumbers(values) ? values : [], cases: Array.isArray(cases) ? cases.filter(isEmptyCase) : [] };
}

const reference = emptyReference();
const rows = reference.dates.map((date, index) => [date, reference.values[index] ?? ""]);
const resampledMiddleDay = (name: string): CellValue | undefined => spilledBeside(`=RESAMPLE(A1:A3,B1:B3,"D",${name})`, rows)[1]?.[1];
const rolledFirstWindow = (name: string): CellValue | undefined => spilledBeside(`=ROLLING(B1:B3,"1D",${name},0,A1:A3,"left")`, rows)[0]?.[0];

describe("over no points, RESAMPLE and ROLLING answer as pandas 3.1.2 does", () => {
  it("has the fixture's cases", () => assert.ok(reference.cases.length > 0 && rows.length === 3));
  reference.cases.forEach((each) => {
    it(each.function, () => {
      assert.equal(resampledMiddleDay(each.function), each.resample, `RESAMPLE ${each.function}`);
      assert.equal(rolledFirstWindow(each.function), each.rolling, `ROLLING ${each.function}`);
    });
  });
});
