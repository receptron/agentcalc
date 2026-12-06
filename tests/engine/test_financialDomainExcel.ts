// The financial functions' domain limits against Excel's recorded answers
// (tests/engine/fixtures/financial-domain-excel.json): where Excel answers #NUM!, #DIV/0! or a value.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("the financial functions' domain limits against Excel's recorded answers", () => {
  recordedCases("financial-domain-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
