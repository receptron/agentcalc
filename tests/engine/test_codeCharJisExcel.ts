// CODE and CHAR by JIS X 0208 against Excel's recorded ja-JP answers (tests/engine/fixtures/code-char-jis-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("CODE and CHAR by JIS X 0208 against Excel's recorded answers", () => {
  recordedCases("code-char-jis-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
