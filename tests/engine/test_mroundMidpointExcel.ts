// MROUND of a quotient at, just below or just above a half, against Excel's recorded answers
// (tests/engine/fixtures/mround-midpoint-excel.json): each recorded formula at its cell.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("MROUND near a half, against Excel's recorded answers", () => {
  recordedCases("mround-midpoint-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
