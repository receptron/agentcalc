// The COUNTIF family against Excel's recorded answers (tests/engine/fixtures/criteria-empty-text-excel.json):
// "<>" counts a formula answering "", which is empty text, not a blank cell.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("Criteria over a formula's empty text, against Excel's recorded answers", () => {
  recordedCases("criteria-empty-text-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
