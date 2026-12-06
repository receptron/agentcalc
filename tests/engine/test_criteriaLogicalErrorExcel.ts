// COUNTIF-family criteria that is or names a logical or an error value, against Excel's recorded answers
// (tests/engine/fixtures/criteria-logical-error-excel.json): each recorded formula at its cell beside its setup cells.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("COUNTIF-family criteria naming a logical or an error, against Excel's recorded answers", () => {
  recordedCases("criteria-logical-error-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
