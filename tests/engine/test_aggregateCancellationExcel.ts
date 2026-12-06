// SUM, AVERAGEA, SUBTOTAL and AGGREGATE whose final addition cancels, against Excel's recorded answers
// (tests/engine/fixtures/aggregate-cancellation-excel.json): each recorded formula at its cell beside its setup cells.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("aggregates whose final addition cancels, against Excel's recorded answers", () => {
  recordedCases("aggregate-cancellation-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
