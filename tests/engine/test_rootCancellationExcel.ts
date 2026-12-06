// Formulas whose + or - cancels, at their root (answered 0) or below it (the residue kept), against Excel's
// recorded answers compared exactly (tests/engine/fixtures/root-cancellation-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("formulas whose + or - cancels, against Excel's recorded answers", () => {
  recordedCases("root-cancellation-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
