// ACCRINT against Excel's recorded answers (tests/engine/fixtures/accrint-excel.json): quasi-coupon
// periods after first_interest, first_interest before issue, calc_method FALSE, a grid before 1900.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { errorCodeOf, type CellValue } from "../../src/engine/index.ts";
import { assertRelativelyClose } from "./closeness.ts";
import { calculatedAround, hasRecordedFields } from "./recordedExcelCases.ts";
import { referenceCases } from "./referenceFixture.ts";

type Written = string | number | boolean;

interface RecordedCase {
  id: string;
  file: string;
  formula: string;
  cell: string;
  setup: Record<string, Written>;
  expect: number | { error: string };
}

const isRecordedCase = (value: unknown): value is RecordedCase => hasRecordedFields(value, ["id", "formula", "cell", "setup", "expect"]);

const RECORDED_CASES = referenceCases("accrint-excel.json", isRecordedCase);

/** What the recorded formula answers at its cell beside its setup cells. */
function answer(recorded: RecordedCase): CellValue {
  const { calculated, at } = calculatedAround(recorded, 1, 1);
  return calculated[at.row]?.[at.col] ?? "";
}

describe("ACCRINT against Excel's recorded answers", () => {
  RECORDED_CASES.forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => {
      const actual = answer(recorded);
      if (typeof recorded.expect === "number") assertRelativelyClose(actual, recorded.expect, recorded.id);
      else assert.equal(errorCodeOf(actual), recorded.expect.error, recorded.id);
    });
  });
});
