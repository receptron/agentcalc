// The BIT functions reading a logical as 1 or 0 and shifting as Excel does, against Excel's recorded answers
// (tests/engine/fixtures/bit-functions-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("BIT functions, against Excel's recorded answers", () => {
  recordedCases("bit-functions-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
