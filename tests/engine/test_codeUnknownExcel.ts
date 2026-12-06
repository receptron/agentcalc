// CODE of a character outside Windows-1252 and JIS X 0208 against Mac Excel's recorded answers (tests/engine/fixtures/code-unknown-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("CODE of a character neither table holds against Excel's recorded answers", () => {
  recordedCases("code-unknown-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
