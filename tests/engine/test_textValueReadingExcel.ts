// Text read as a number, a date or a time, in VALUE, DATEVALUE, TIMEVALUE, NUMBERVALUE, arithmetic and
// criteria, against Excel's recorded answers (tests/engine/fixtures/text-value-reading-excel.json):
// each recorded formula at its cell beside its setup cells.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { errorCodeOf, type CellValue } from "../../src/engine/index.ts";
import { RELATIVE_TOLERANCE } from "./closeness.ts";
import { calculatedAround, hasRecordedFields } from "./recordedExcelCases.ts";
import { pinRecordingClock } from "./recordingClock.ts";
import { referenceCases } from "./referenceFixture.ts";

type RecordedValue = string | number | boolean | null | { error: string };

interface RecordedCase {
  id: string;
  file: string;
  formula: string;
  cell: string;
  setup: Record<string, string | number | boolean>;
  expect: RecordedValue | RecordedValue[];
}

const isRecordedCase = (value: unknown): value is RecordedCase => hasRecordedFields(value, ["id", "formula", "cell", "setup", "expect"]);

const RECORDED_CASES = referenceCases("text-value-reading-excel.json", isRecordedCase);

const expectedCells = (expect: RecordedCase["expect"]): RecordedValue[] => (Array.isArray(expect) ? expect : [expect]);

/** The recorded formula's answers at its cell and the cells its spill covers, in row order. */
function answers(recorded: RecordedCase): CellValue[] {
  const expected = expectedCells(recorded.expect);
  const { calculated, at } = calculatedAround(recorded, expected.length, expected.length);
  return expected.map((_, index) => calculated[at.row]?.[at.col + index] ?? "");
}

/** Whether an answer is the recorded one: a number within the tests' relative tolerance, a blank as "" or 0. */
function sameAnswer(actual: CellValue, expected: RecordedValue): boolean {
  if (expected === null) return actual === "" || actual === 0;
  if (typeof expected === "object") return errorCodeOf(actual) === expected.error;
  if (typeof expected === "number" && typeof actual === "number") return Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(Math.abs(expected), 1);
  return actual === expected;
}

describe("text read as a value against Excel's recorded answers", () => {
  pinRecordingClock();

  it("has the recorded cases", () => assert.ok(RECORDED_CASES.length > 0));

  RECORDED_CASES.forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => {
      const actual = answers(recorded);
      const expected = expectedCells(recorded.expect);
      assert.ok(
        expected.every((value, index) => sameAnswer(actual[index] ?? "", value)),
        `${JSON.stringify(actual)} vs ${JSON.stringify(recorded.expect)}`,
      );
    });
  });
});
