// Lookups against Excel's recorded answers (tests/engine/fixtures/lookup-number-text-excel.json): an exact
// match never pairs a number with a text that reads as it, and MATCH given an array of lookup values reads a
// match type other than -1, 0 and 1 by its sign.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("Lookups of numbers and number-like text, against Excel's recorded answers", () => {
  recordedCases("lookup-number-text-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
