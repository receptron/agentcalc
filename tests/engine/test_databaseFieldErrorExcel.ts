// The database functions given a field that refers to an error cell, or an error written in place,
// against Excel's recorded answers (tests/engine/fixtures/database-field-error-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("database functions given an error as the field, against Excel's recorded answers", () => {
  recordedCases("database-field-error-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
