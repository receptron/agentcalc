// RESAMPLE against pandas' resample(rule).agg(function), over the dates tests/tools/generate_resample_reference.py
// drew: every period pandas lays out, empty ones included, with pandas' label, and each answer at a relative
// error of 1e-9. A period with no dates answers as pandas does (SUM and COUNT 0, another function NaN as #N/A).
// Where a period's dates hold no number the function runs over its blank cells, as Excel's would; where pandas
// writes NaN over numbers it has (STDEV of one), the function's own error.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { closeToPandas, describeReference, isCellList, isCellTable, pandasReference, tableAnswer } from "./pandasReference.ts";

interface ResampleCase {
  rule: string;
  function: string;
  dates: number[];
  rows: (number | string | null)[][];
  labels: number[];
  expected: (number | string | null)[][];
  counts: number[][];
  sizes: number[];
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((each) => typeof each === "number");

/** The fields that tally a case's periods: how many numbers each column held, and how many dates each period held. */
const hasPeriodTallies = (value: object): boolean =>
  "counts" in value && Array.isArray(value.counts) && value.counts.every(isNumberList) && "sizes" in value && isNumberList(value.sizes);

const isResampleCase = (value: unknown): value is ResampleCase =>
  typeof value === "object" &&
  value !== null &&
  "rule" in value &&
  typeof value.rule === "string" &&
  "function" in value &&
  typeof value.function === "string" &&
  "dates" in value &&
  isNumberList(value.dates) &&
  "rows" in value &&
  isCellTable(value.rows) &&
  "labels" in value &&
  isNumberList(value.labels) &&
  "expected" in value &&
  isCellTable(value.expected) &&
  hasPeriodTallies(value) &&
  value.expected.every(isCellList);

const reference = pandasReference("resample-reference.json", isResampleCase);

/** What each function answers over a period's blank cells, where its dates hold no number. */
const NO_NUMBERS: Readonly<Record<string, CellValue>> = { SUM: 0, COUNT: 0, AVERAGE: "#DIV/0!", MAX: 0, MIN: 0, STDEV: "#DIV/0!", MEDIAN: "#NUM!" };
/** The error a function answers where pandas writes NaN over numbers it has (STDEV of one). */
const TOO_FEW_NUMBERS: Readonly<Record<string, CellValue>> = { STDEV: "#DIV/0!" };
const LETTER_B = "B".charCodeAt(0);

function formulaOf(each: ResampleCase): string {
  const rows = each.dates.length;
  const lastColumn = String.fromCharCode(LETTER_B + (each.rows[0]?.length ?? 1) - 1);
  return `=RESAMPLE(A1:A${rows},B1:${lastColumn}${rows},"${each.rule}",${each.function})`;
}

function expectedAt(each: ResampleCase, period: number, column: number): CellValue | undefined {
  if (each.sizes[period] === 0) return each.expected[period]?.[column] ?? undefined;
  if ((each.counts[period]?.[column] ?? 0) === 0) {
    if (each.function === "SUM" || each.function === "COUNT") assert.equal(each.expected[period]?.[column], 0, "pandas' sum and count of no numbers");
    return NO_NUMBERS[each.function];
  }
  const expected = each.expected[period]?.[column];
  return expected === "#N/A" ? TOO_FEW_NUMBERS[each.function] : (expected ?? undefined);
}

const agrees = (actual: CellValue | undefined, expected: CellValue | undefined): boolean =>
  typeof expected === "number" && typeof actual === "number" ? closeToPandas(actual, expected) : actual === expected;

describeReference(
  "RESAMPLE against pandas",
  reference,
  (each) => `${formulaOf(each)} over ${JSON.stringify(each.dates)}`,
  (each) => {
    const answers = tableAnswer(
      () => formulaOf(each),
      each.dates.map((date, row) => [date, ...(each.rows[row] ?? [])]),
    );
    assert.equal(answers.length, each.labels.length, JSON.stringify(answers));
    answers.forEach((line, period) => {
      assert.ok(agrees(line[0], each.labels[period]), `label ${period}: ${String(line[0])} vs ${each.labels[period]}`);
      line.slice(1).forEach((answer, column) => {
        const expected = expectedAt(each, period, column);
        assert.ok(agrees(answer, expected), `period ${period} column ${column}: ${String(answer)} vs ${String(expected)}`);
      });
    });
  },
);
