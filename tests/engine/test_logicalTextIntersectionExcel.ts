// Text read as a logical value, and the intersection operator, against Excel's recorded answers
// (tests/engine/fixtures/logical-text-intersection-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("logical text and the intersection operator, against Excel's recorded answers", () => {
  recordedCases("logical-text-intersection-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
