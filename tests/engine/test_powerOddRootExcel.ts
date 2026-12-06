// A negative base to an exponent that is 1/odd, and SERIESSUM's powers of a negative x, against Excel's
// recorded answers (tests/engine/fixtures/power-odd-root-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("the odd root of a negative base, against Excel's recorded answers", () => {
  recordedCases("power-odd-root-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
