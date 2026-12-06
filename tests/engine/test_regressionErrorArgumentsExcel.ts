// LINEST, LOGEST, TREND and GROWTH given an error in an argument, against Excel's recorded answers
// (tests/engine/fixtures/regression-error-arguments-excel.json): each recorded formula at its cell
// beside its setup cells.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("regression functions given an error argument, against Excel's recorded answers", () => {
  recordedCases("regression-error-arguments-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
