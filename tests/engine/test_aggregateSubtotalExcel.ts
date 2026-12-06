// AGGREGATE and SUBTOTAL against Excel's recorded answers (tests/engine/fixtures/aggregate-subtotal-excel.json):
// reference-only arguments, the lifted fourth argument, blank cells in the array form, nested totals.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("AGGREGATE and SUBTOTAL against Excel's recorded answers", () => {
  recordedCases("aggregate-subtotal-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
