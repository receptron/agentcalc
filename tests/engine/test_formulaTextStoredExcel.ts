// FORMULATEXT answering the formula as Excel stores it, against Excel's recorded answers
// (tests/engine/fixtures/formulatext-stored-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("FORMULATEXT's stored form, against Excel's recorded answers", () => {
  recordedCases("formulatext-stored-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
