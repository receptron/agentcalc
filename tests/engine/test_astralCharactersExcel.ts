// Characters outside the BMP counted as one, and `?` matching one UTF-16 unit, against Excel's recorded
// answers (tests/engine/fixtures/astral-characters-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("characters outside the BMP, against Excel's recorded answers", () => {
  recordedCases("astral-characters-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
