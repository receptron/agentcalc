// A failing calculation in a function argument met as its error value in its turn, against Excel's recorded
// answers (tests/engine/fixtures/argument-failure-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("a failing argument calculation, against Excel's recorded answers", () => {
  recordedCases("argument-failure-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
