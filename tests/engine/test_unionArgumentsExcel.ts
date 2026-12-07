// A union or a bracketed area given to list functions, against Excel's recorded answers
// (tests/engine/fixtures/union-arguments-excel.json): the native list functions read a union's areas,
// the Analysis ToolPak ones (GCD, LCM, MULTINOMIAL, IMSUM, IMPRODUCT) and CONCAT/TEXTJOIN answer #VALUE!.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("a union given to list functions, against Excel's recorded answers", () => {
  recordedCases("union-arguments-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
