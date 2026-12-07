// ROW and COLUMN over a value, and ROWS and COLUMNS of a scalar, against Excel's recorded answers
// (tests/engine/fixtures/row-column-values-excel.json): each recorded formula at its cell beside its setup cells.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("ROW, COLUMN, ROWS and COLUMNS of a value, against Excel's recorded answers", () => {
  recordedCases("row-column-values-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
