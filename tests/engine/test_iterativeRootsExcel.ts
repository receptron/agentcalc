// IRR, XIRR, MIRR and RATE against Excel's recorded answers (tests/engine/fixtures/iterative-roots-excel.json):
// the roots Excel's searches find, and the domain rules around them.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("IRR, XIRR, MIRR and RATE against Excel's recorded answers", () => {
  recordedCases("iterative-roots-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
